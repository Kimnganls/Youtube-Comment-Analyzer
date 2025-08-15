document.addEventListener('DOMContentLoaded', function() {
    const startBtn = document.getElementById('startBtn');
    const exportBtn = document.getElementById('exportBtn');
    const clearBtn = document.getElementById('clearBtn');
    const status = document.getElementById('status');
    const progressBar = document.getElementById('progressBar');
    const progressFill = document.getElementById('progressFill');
    const stats = document.getElementById('stats');
    const commentCount = document.getElementById('commentCount');
    const positiveCount = document.getElementById('positiveCount');
    const maxCommentsInput = document.getElementById('maxComments');
    const scrollDelayInput = document.getElementById('scrollDelay');

    let isCollecting = false;
    let collectedData = [];

    // Load saved data on popup open
    loadSavedData();

    startBtn.addEventListener('click', async function() {
        if (isCollecting) {
            stopCollection();
            return;
        }

        try {
            const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
            
            if (!tab.url.includes('youtube.com/watch')) {
                updateStatus('❌ Vui lòng mở video YouTube', 'error');
                return;
            }

            startCollection(tab.id);
        } catch (error) {
            updateStatus('❌ Lỗi: ' + error.message, 'error');
        }
    });

    exportBtn.addEventListener('click', function() {
        if (collectedData.length === 0) {
            updateStatus('❌ Chưa có dữ liệu để xuất', 'error');
            return;
        }
        exportToExcel();
    });

    clearBtn.addEventListener('click', function() {
        if (confirm('Bạn có chắc muốn xóa tất cả dữ liệu đã thu thập?')) {
            clearData();
        }
    });

    function startCollection(tabId) {
        isCollecting = true;
        startBtn.textContent = '⏹️ Dừng thu thập';
        startBtn.className = 'btn-secondary';
        progressBar.classList.remove('hidden');
        
        const settings = {
            maxComments: parseInt(maxCommentsInput.value),
            scrollDelay: parseInt(scrollDelayInput.value)
        };

        chrome.tabs.sendMessage(tabId, {
            action: 'startCollection',
            settings: settings
        });

        updateStatus('🔄 Đang thu thập comment...', 'collecting');
    }

    function stopCollection() {
        isCollecting = false;
        startBtn.textContent = '🚀 Bắt đầu thu thập';
        startBtn.className = 'btn-primary';
        
        chrome.tabs.query({ active: true, currentWindow: true }, function(tabs) {
            if (tabs[0]) {
                chrome.tabs.sendMessage(tabs[0].id, { action: 'stopCollection' });
            }
        });
    }

    // Listen for messages from content script
    chrome.runtime.onMessage.addListener(function(request, sender, sendResponse) {
        if (request.action === 'updateProgress') {
            updateProgress(request.data);
        } else if (request.action === 'collectionComplete') {
            collectionComplete(request.data);
        } else if (request.action === 'collectionError') {
            updateStatus('❌ ' + request.error, 'error');
            stopCollection();
        }
    });

    function updateProgress(data) {
        const progress = (data.current / data.total) * 100;
        progressFill.style.width = progress + '%';
        
        commentCount.textContent = data.current;
        positiveCount.textContent = data.positive;
        
        stats.classList.remove('hidden');
        updateStatus(`🔄 Đã thu thập ${data.current}/${data.total} comment`, 'collecting');
    }

    function collectionComplete(data) {
        isCollecting = false;
        startBtn.textContent = '🚀 Bắt đầu thu thập';
        startBtn.className = 'btn-primary';
        progressBar.classList.add('hidden');
        
        collectedData = data;
        saveData(data);
        
        exportBtn.classList.remove('hidden');
        clearBtn.classList.remove('hidden');
        
        updateStatus(`✅ Hoàn thành! Thu thập được ${data.length} comment`, 'success');
    }

    function updateStatus(message, type = 'info') {
        status.textContent = message;
        status.className = `status ${type}`;
    }

    function exportToExcel() {
        const videoTitle = collectedData[0]?.videoTitle || 'YouTube Video';
        const videoUrl = collectedData[0]?.videoUrl || '';
        
        // Create worksheet data
        const wsData = [
            ['PHÂN TÍCH COMMENT YOUTUBE'],
            ['Video:', videoTitle],
            ['URL:', videoUrl],
            ['Thời gian phân tích:', new Date().toLocaleString('vi-VN')],
            ['Tổng số comment:', collectedData.length],
            [],
            ['STT', 'Tên người dùng', 'Thời gian', 'Comment', 'Số like', 'Phản hồi', 'Cảm xúc', 'Độ tin cậy']
        ];

        collectedData.forEach((comment, index) => {
            wsData.push([
                index + 1,
                comment.author,
                comment.timestamp,
                comment.text,
                comment.likes,
                comment.replies,
                comment.sentiment,
                comment.confidence
            ]);
        });

        // Add summary statistics
        const positiveComments = collectedData.filter(c => c.sentiment === 'Tích cực').length;
        const negativeComments = collectedData.filter(c => c.sentiment === 'Tiêu cực').length;
        const neutralComments = collectedData.filter(c => c.sentiment === 'Trung tính').length;

        wsData.push([]);
        wsData.push(['THỐNG KÊ TỔNG QUAN']);
        wsData.push(['Tích cực:', positiveComments, `${((positiveComments/collectedData.length)*100).toFixed(1)}%`]);
        wsData.push(['Tiêu cực:', negativeComments, `${((negativeComments/collectedData.length)*100).toFixed(1)}%`]);
        wsData.push(['Trung tính:', neutralComments, `${((neutralComments/collectedData.length)*100).toFixed(1)}%`]);

        // Convert to CSV
        const csv = wsData.map(row => 
            row.map(cell => 
                typeof cell === 'string' && cell.includes(',') 
                    ? `"${cell.replace(/"/g, '""')}"` 
                    : cell
            ).join(',')
        ).join('\n');

        // Add BOM for proper UTF-8 encoding in Excel
        const bom = '\uFEFF';
        const blob = new Blob([bom + csv], { type: 'text/csv;charset=utf-8;' });
        
        const link = document.createElement('a');
        const url = URL.createObjectURL(blob);
        link.setAttribute('href', url);
        link.setAttribute('download', `youtube_comments_${Date.now()}.csv`);
        link.style.visibility = 'hidden';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        
        updateStatus('✅ Đã xuất file Excel thành công!', 'success');
    }

    function clearData() {
        collectedData = [];
        chrome.storage.local.remove(['commentData']);
        
        exportBtn.classList.add('hidden');
        clearBtn.classList.add('hidden');
        stats.classList.add('hidden');
        progressBar.classList.add('hidden');
        
        commentCount.textContent = '0';
        positiveCount.textContent = '0';
        progressFill.style.width = '0%';
        
        updateStatus('🗑️ Đã xóa tất cả dữ liệu', 'info');
    }

    function saveData(data) {
        chrome.storage.local.set({ commentData: data });
    }

    function loadSavedData() {
        chrome.storage.local.get(['commentData'], function(result) {
            if (result.commentData && result.commentData.length > 0) {
                collectedData = result.commentData;
                
                const positive = collectedData.filter(c => c.sentiment === 'Tích cực').length;
                
                commentCount.textContent = collectedData.length;
                positiveCount.textContent = positive;
                
                stats.classList.remove('hidden');
                exportBtn.classList.remove('hidden');
                clearBtn.classList.remove('hidden');
                
                updateStatus(`📁 Đã tải ${collectedData.length} comment từ lần trước`, 'success');
            }
        });
    }
});