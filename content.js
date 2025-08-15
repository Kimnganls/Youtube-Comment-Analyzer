// YouTube Comment Analyzer Content Script
class YouTubeCommentAnalyzer {
    constructor() {
        this.isCollecting = false;
        this.collectedComments = new Set();
        this.commentData = [];
        this.settings = {
            maxComments: 500,
            scrollDelay: 2000
        };
        
        // Vietnamese sentiment keywords
        this.sentimentKeywords = {
            positive: [
                'tuyệt vời', 'hay', 'đẹp', 'giỏi', 'xuất sắc', 'tốt', 'yêu', 'thích', 'cảm ơn',
                'amazing', 'great', 'good', 'love', 'like', 'awesome', 'beautiful', 'perfect',
                'excellent', 'wonderful', 'fantastic', 'brilliant', 'outstanding', 'impressive',
                '👍', '❤️', '😍', '🥰', '😊', '👏', '🔥', '💯', '⭐', '🌟'
            ],
            negative: [
                'tệ', 'dở', 'xấu', 'ghét', 'không thích', 'tồi tệ', 'kém', 'chán', 'buồn',
                'bad', 'hate', 'terrible', 'awful', 'horrible', 'worst', 'suck', 'boring',
                'disappointed', 'annoying', 'stupid', 'ridiculous', 'pathetic', 'useless',
                '👎', '😠', '😡', '😢', '😭', '🤮', '💩', '😤', '🙄', '😞'
            ]
        };
    }

    // Listen for messages from popup
    init() {
        chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
            if (request.action === 'startCollection') {
                this.settings = { ...this.settings, ...request.settings };
                this.startCollection();
            } else if (request.action === 'stopCollection') {
                this.stopCollection();
            }
            sendResponse({ status: 'received' });
        });
    }

    async startCollection() {
        if (this.isCollecting) return;
        
        this.isCollecting = true;
        this.collectedComments.clear();
        this.commentData = [];
        
        try {
            // Wait for comments to load
            await this.waitForComments();
            
            // Scroll to load comments
            await this.scrollAndCollect();
            
            // Process collected comments
            this.processComments();
            
            // Send completion message
            chrome.runtime.sendMessage({
                action: 'collectionComplete',
                data: this.commentData
            });
            
        } catch (error) {
            chrome.runtime.sendMessage({
                action: 'collectionError',
                error: error.message
            });
        } finally {
            this.isCollecting = false;
        }
    }

    stopCollection() {
        this.isCollecting = false;
    }

    async waitForComments() {
        return new Promise((resolve, reject) => {
            let attempts = 0;
            const maxAttempts = 30;
            
            const checkComments = () => {
                const comments = document.querySelectorAll('#content-text');
                if (comments.length > 0) {
                    resolve();
                } else if (attempts < maxAttempts) {
                    attempts++;
                    setTimeout(checkComments, 1000);
                } else {
                    reject(new Error('Không tìm thấy comment. Hãy cuộn xuống để tải comment trước.'));
                }
            };
            
            checkComments();
        });
    }

    async scrollAndCollect() {
        let previousHeight = 0;
        let stagnantCount = 0;
        let scrollCount = 0;
        
        while (this.isCollecting && this.collectedComments.size < this.settings.maxComments) {
            // Collect current comments
            this.collectCurrentComments();
            
            // Send progress update
            chrome.runtime.sendMessage({
                action: 'updateProgress',
                data: {
                    current: this.collectedComments.size,
                    total: this.settings.maxComments,
                    positive: this.commentData.filter(c => c.sentiment === 'Tích cực').length
                }
            });
            
            // Scroll down
            const currentHeight = document.documentElement.scrollHeight;
            window.scrollTo(0, currentHeight);
            scrollCount++;
            
            // Wait for new content to load
            await new Promise(resolve => setTimeout(resolve, this.settings.scrollDelay));
            
            // Check if new content loaded
            const newHeight = document.documentElement.scrollHeight;
            if (newHeight === previousHeight) {
                stagnantCount++;
                if (stagnantCount >= 3) {
                    // No more content, we've reached the end
                    break;
                }
            } else {
                stagnantCount = 0;
                previousHeight = newHeight;
            }
            
            // Safety check to prevent infinite scrolling
            if (scrollCount > 50) {
                break;
            }
        }
    }

    collectCurrentComments() {
        const commentElements = document.querySelectorAll('ytd-comment-thread-renderer');
        
        commentElements.forEach(element => {
            const commentId = element.querySelector('#content-text')?.textContent?.trim();
            if (!commentId || this.collectedComments.has(commentId)) return;
            
            try {
                const comment = this.extractCommentData(element);
                if (comment) {
                    this.collectedComments.add(commentId);
                    this.commentData.push(comment);
                }
            } catch (error) {
                console.warn('Error extracting comment:', error);
            }
        });
    }

    extractCommentData(element) {
        try {
            const contentText = element.querySelector('#content-text');
            const authorName = element.querySelector('#author-text');
            const timestamp = element.querySelector('.published-time-text a');
            const likeButton = element.querySelector('#vote-count-middle');
            const replyCount = element.querySelector('#reply-count');
            
            if (!contentText || !authorName) return null;
            
            const text = contentText.textContent.trim();
            const author = authorName.textContent.trim();
            const time = timestamp ? timestamp.textContent.trim() : '';
            const likes = likeButton ? this.parseNumber(likeButton.textContent.trim()) : 0;
            const replies = replyCount ? this.parseNumber(replyCount.textContent.trim()) : 0;
            
            // Analyze sentiment
            const sentimentResult = this.analyzeSentiment(text);
            
            return {
                author: author,
                text: text,
                timestamp: time,
                likes: likes,
                replies: replies,
                sentiment: sentimentResult.sentiment,
                confidence: sentimentResult.confidence,
                videoTitle: document.title.replace(' - YouTube', ''),
                videoUrl: window.location.href,
                collectedAt: new Date().toISOString()
            };
        } catch (error) {
            console.warn('Error in extractCommentData:', error);
            return null;
        }
    }

    parseNumber(str) {
        if (!str) return 0;
        
        // Handle K, M notations
        const cleanStr = str.toLowerCase().replace(/[^\d.,km]/g, '');
        const num = parseFloat(cleanStr);
        
        if (cleanStr.includes('k')) {
            return Math.floor(num * 1000);
        } else if (cleanStr.includes('m')) {
            return Math.floor(num * 1000000);
        }
        
        return Math.floor(num) || 0;
    }

    analyzeSentiment(text) {
        const lowerText = text.toLowerCase();
        let positiveScore = 0;
        let negativeScore = 0;
        
        // Count positive keywords
        this.sentimentKeywords.positive.forEach(keyword => {
            const regex = new RegExp(keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
            const matches = (text.match(regex) || []).length;
            positiveScore += matches;
        });
        
        // Count negative keywords
        this.sentimentKeywords.negative.forEach(keyword => {
            const regex = new RegExp(keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
            const matches = (text.match(regex) || []).length;
            negativeScore += matches;
        });
        
        // Additional heuristics
        const exclamationCount = (text.match(/!/g) || []).length;
        const questionCount = (text.match(/\?/g) || []).length;
        const capsRatio = (text.match(/[A-Z]/g) || []).length / text.length;
        
        // Adjust scores based on text characteristics
        if (exclamationCount > 0) {
            if (positiveScore > negativeScore) {
                positiveScore += exclamationCount * 0.5;
            } else if (negativeScore > positiveScore) {
                negativeScore += exclamationCount * 0.5;
            }
        }
        
        if (capsRatio > 0.3) {
            negativeScore += 0.5; // CAPS often indicates anger
        }
        
        // Determine sentiment
        let sentiment, confidence;
        
        if (positiveScore > negativeScore) {
            sentiment = 'Tích cực';
            confidence = Math.min(0.9, 0.6 + (positiveScore - negativeScore) * 0.1);
        } else if (negativeScore > positiveScore) {
            sentiment = 'Tiêu cực';
            confidence = Math.min(0.9, 0.6 + (negativeScore - positiveScore) * 0.1);
        } else {
            sentiment = 'Trung tính';
            confidence = 0.5;
        }
        
        // Convert confidence to percentage
        confidence = Math.round(confidence * 100);
        
        return { sentiment, confidence };
    }

    processComments() {
        // Sort by likes descending
        this.commentData.sort((a, b) => b.likes - a.likes);
        
        // Add ranking
        this.commentData.forEach((comment, index) => {
            comment.rank = index + 1;
        });
    }
}

// Initialize the analyzer
const analyzer = new YouTubeCommentAnalyzer();
analyzer.init();