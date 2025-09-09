// Initialize socket connection
const socket = io({
    reconnection: true,
    reconnectionAttempts: 5,
    reconnectionDelay: 1000
});

// Mesh networking variables
let peer;
let connections = {};
let isInMeshMode = false;
let peerId;
let discoveredPeers = new Set();
let meshMessageHistory = {};
let meshDB;

// Application state
let currentChannel = 'general';
let username = '';
let lastActivity = Date.now();
let typingTimer;
let isTyping = false;

// DOM elements
const usernameInput = document.getElementById('usernameInput');
const messageInput = document.getElementById('messageInput');
const sendButton = document.getElementById('sendButton');
const messagesContainer = document.getElementById('messagesContainer');
const connectionStatus = document.getElementById('connectionStatus');
const userCount = document.getElementById('userCount');
const currentTime = document.getElementById('currentTime');
const typingIndicator = document.getElementById('typingIndicator');
const emergencyBanner = document.getElementById('emergencyBanner');
const connectionModal = document.getElementById('connectionModal');

// Channel message counts
const messageCounts = {
    general: 0,
    emergency: 0,
    resources: 0,
    news: 0
};

// Initialize application
function init() {
    loadSavedUsername();
    setupEventListeners();
    updateTime();
    setInterval(updateTime, 1000);
    
    // Initialize mesh networking capabilities
    initializeMeshNetworking();
    initializeMeshStorage();
    enhancePeerDiscovery();
    
    // Focus on message input if username exists
    if (username) {
        messageInput.focus();
    } else {
        usernameInput.focus();
    }
    
    // Setup modal mesh mode button
    const modalMeshButton = document.getElementById('modalMeshButton');
    if (modalMeshButton) {
        modalMeshButton.addEventListener('click', () => {
            if (!isInMeshMode) {
                switchToMeshMode();
            }
        });
    }
}

// Load saved username from localStorage
function loadSavedUsername() {
    const savedUsername = localStorage.getItem('communityChat_username');
    if (savedUsername) {
        username = savedUsername;
        usernameInput.value = username;
        validateInputs();
    }
}

// Setup event listeners
function setupEventListeners() {
    // Username input
    usernameInput.addEventListener('input', handleUsernameChange);
    usernameInput.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') {
            // Emit userJoin event when user presses Enter to confirm username
            if (username && socket.connected) {
                socket.emit('userJoin', { username });
            }
            messageInput.focus();
        }
    });
    
    // Add blur event to emit userJoin when user clicks away from username field
    usernameInput.addEventListener('blur', () => {
        if (username && socket.connected) {
            socket.emit('userJoin', { username });
        }
    });
    
    // Message input
    messageInput.addEventListener('input', handleMessageInput);
    messageInput.addEventListener('keypress', handleMessageKeyPress);
    
    // Send button
    sendButton.addEventListener('click', sendMessage);
    
    // Channel buttons
    document.querySelectorAll('.channel-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const channel = btn.dataset.channel;
            switchChannel(channel);
        });
    });
    
    // Keep connection alive
    setInterval(() => {
        if (socket.connected) {
            socket.emit('ping');
        }
    }, 30000);
}

// Handle username changes
function handleUsernameChange(e) {
    const newUsername = e.target.value.trim();
    
    if (newUsername) {
        // Just store the username locally but don't emit join event yet
        username = newUsername;
        localStorage.setItem('communityChat_username', username);
    }
    
    validateInputs();
}

// Handle message input
function handleMessageInput(e) {
    validateInputs();
    
    // Handle typing indicator - only if we have a username and are in a message input
    if (!isTyping && username && e.target.value.trim() && e.target.id === 'messageInput') {
        isTyping = true;
        socket.emit('typing', { channel: currentChannel });
    }
    
    clearTimeout(typingTimer);
    typingTimer = setTimeout(() => {
        if (isTyping) {
            isTyping = false;
            socket.emit('stopTyping', { channel: currentChannel });
        }
    }, 1000);
}

// Handle message input key press
function handleMessageKeyPress(e) {
    if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        sendMessage();
    }
}

// Validate inputs and enable/disable send button
function validateInputs() {
    const hasUsername = usernameInput.value.trim().length > 0;
    const hasMessage = messageInput.value.trim().length > 0;
    
    sendButton.disabled = !(hasUsername && hasMessage);
    
    if (hasUsername && hasMessage) {
        sendButton.classList.add('enabled');
    } else {
        sendButton.classList.remove('enabled');
    }
}

// Send message
function sendMessage() {
    const message = messageInput.value.trim();
    const user = usernameInput.value.trim();
    
    if (!message || !user) return;
    
    // Update username if changed
    if (user !== username) {
        username = user;
        localStorage.setItem('communityChat_username', username);
        
        if (!isInMeshMode && socket.connected) {
            socket.emit('userJoin', { username });
        }
    }
    
    const messageObj = {
        id: Date.now() + Math.random(),
        username: username,
        content: message,
        channel: currentChannel,
        timestamp: new Date(),
        isSystem: false
    };
    
    if (isInMeshMode) {
        // Send via mesh network
        const messageData = {
            type: 'message',
            message: messageObj
        };
        
        // Store in own message history
        if (!meshMessageHistory[currentChannel]) {
            meshMessageHistory[currentChannel] = [];
        }
        meshMessageHistory[currentChannel].push(messageObj);
        storeMeshMessage(messageObj);
        
        // Send to all connected peers
        Object.values(connections).forEach(conn => {
            conn.send(messageData);
        });
        
        // Add to own display
        addMessage(messageObj);
    } else if (socket.connected) {
        // Send via socket.io
        socket.emit('sendMessage', {
            content: message,
            channel: currentChannel
        });
    }
    
    // Clear input and stop typing
    messageInput.value = '';
    validateInputs();
    
    if (isTyping) {
        isTyping = false;
        if (isInMeshMode) {
            Object.values(connections).forEach(conn => {
                conn.send({
                    type: 'stopTyping',
                    channel: currentChannel
                });
            });
        } else {
            socket.emit('stopTyping', { channel: currentChannel });
        }
    }
    
    // Focus back on input
    messageInput.focus();
}

// Switch channel
function switchChannel(channel) {
    if (channel === currentChannel) return;
    
    // Update active channel button
    document.querySelectorAll('.channel-btn').forEach(btn => {
        btn.classList.remove('active');
    });
    document.querySelector(`[data-channel="${channel}"]`).classList.add('active');
    
    // Update current channel
    currentChannel = channel;
    
    // Clear messages container (keep welcome message for general)
    if (channel === 'general') {
        const welcomeMessage = messagesContainer.querySelector('.welcome-message');
        messagesContainer.innerHTML = '';
        if (welcomeMessage) {
            messagesContainer.appendChild(welcomeMessage);
        }
    } else {
        messagesContainer.innerHTML = '';
    }
    
    // Show/hide emergency banner
    if (channel === 'emergency') {
        emergencyBanner.style.display = 'block';
    } else {
        emergencyBanner.style.display = 'none';
    }
    
    // Reset message count for this channel
    messageCounts[channel] = 0;
    updateChannelCount(channel);
    
    // Request message history
    socket.emit('requestHistory', channel);
    
    // Update placeholder text based on channel
    updateMessagePlaceholder();
    
    // Focus on input
    messageInput.focus();
}

// Update message input placeholder
function updateMessagePlaceholder() {
    const placeholders = {
        general: 'Type your message here...',
        emergency: '🚨 Emergency message only...',
        resources: '📦 Share resources, supplies, services...',
        news: '📰 Share important news and updates...'
    };
    
    messageInput.placeholder = placeholders[currentChannel] || 'Type your message here...';
}

// Add message to chat
function addMessage(message, shouldScroll = true) {
    const messageDiv = document.createElement('div');
    messageDiv.className = `message ${message.isSystem ? 'system-message' : ''}`;
    
    if (message.channel === 'emergency' && !message.isSystem) {
        messageDiv.classList.add('emergency-message');
    }
    
    const time = formatTime(new Date(message.timestamp));
    const isOwnMessage = message.username === username && !message.isSystem;
    
    if (isOwnMessage) {
        messageDiv.classList.add('own-message');
    }
    
    messageDiv.innerHTML = `
        <div class="message-header">
            <span class="username ${message.isSystem ? 'system-username' : ''}">${message.username}</span>
            <span class="timestamp">${time}</span>
        </div>
        <div class="message-content">${escapeHtml(message.content)}</div>
    `;
    
    messagesContainer.appendChild(messageDiv);
    
    if (shouldScroll) {
        scrollToBottom();
    }
    
    // Update channel message count if not current channel
    if (message.channel !== currentChannel && !message.isSystem) {
        messageCounts[message.channel]++;
        updateChannelCount(message.channel);
    }
}

// Update channel message count
function updateChannelCount(channel) {
    const countElement = document.getElementById(`count-${channel}`);
    if (countElement) {
        const count = messageCounts[channel];
        if (count > 0) {
            countElement.textContent = count > 99 ? '99+' : count;
            countElement.style.display = 'inline-block';
        } else {
            countElement.style.display = 'none';
        }
    }
}

// Scroll to bottom
function scrollToBottom() {
    messagesContainer.scrollTop = messagesContainer.scrollHeight;
}

// Format time
function formatTime(date) {
    return date.toLocaleTimeString([], { 
        hour: '2-digit', 
        minute: '2-digit',
        hour12: false 
    });
}

// Update current time
function updateTime() {
    const now = new Date();
    currentTime.textContent = now.toLocaleTimeString([], { 
        hour: '2-digit', 
        minute: '2-digit',
        second: '2-digit',
        hour12: false 
    });
}

// Escape HTML to prevent XSS
function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

// Update connection status
function updateConnectionStatus(status, message) {
    const statusDot = connectionStatus.querySelector('.status-dot');
    const statusText = connectionStatus.querySelector('.status-dot').nextSibling;
    
    statusDot.className = `status-dot ${status}`;
    
    if (typeof statusText === 'object') {
        statusText.textContent = ` ${message}`;
    } else {
        connectionStatus.innerHTML = `<span class="status-dot ${status}"></span> ${message}`;
    }
}

// Socket event handlers
socket.on('connect', () => {
    updateConnectionStatus('connected', 'Connected');
    connectionModal.style.display = 'none';
    
    if (username) {
        socket.emit('userJoin', { username });
    }
});

socket.on('disconnect', () => {
    updateConnectionStatus('disconnected', 'Disconnected');
    connectionModal.style.display = 'flex';
});

socket.on('reconnect', () => {
    updateConnectionStatus('connected', 'Reconnected');
    connectionModal.style.display = 'none';
    
    if (username) {
        socket.emit('userJoin', { username });
    }
});

socket.on('reconnect_failed', () => {
    updateConnectionStatus('error', 'Connection failed');
});

socket.on('userCount', (count) => {
    userCount.textContent = count;
});

socket.on('userJoined', (data) => {
    userCount.textContent = data.userCount;
});

socket.on('userLeft', (data) => {
    userCount.textContent = data.userCount;
});

socket.on('newMessage', (message) => {
    addMessage(message);
    
    // Play notification sound for emergency messages
    if (message.channel === 'emergency' && message.username !== username) {
        playNotificationSound();
    }
});

socket.on('messageHistory', (data) => {
    if (data.channel === currentChannel) {
        data.messages.forEach(message => {
            addMessage(message, false);
        });
        scrollToBottom();
    }
});

socket.on('userTyping', (data) => {
    if (data.channel === currentChannel && data.username !== username) {
        showTypingIndicator(data.username);
    }
});

socket.on('userStoppedTyping', (data) => {
    if (data.channel === currentChannel) {
        hideTypingIndicator();
    }
});

socket.on('serverShutdown', () => {
    const shutdownMessage = {
        username: 'System',
        content: '🛑 Server is shutting down. Please wait for it to restart.',
        timestamp: new Date(),
        isSystem: true,
        channel: currentChannel
    };
    addMessage(shutdownMessage);
});

// Typing indicator functions
function showTypingIndicator(username) {
    const typingText = document.getElementById('typingText');
    typingText.textContent = `${username} is typing...`;
    typingIndicator.style.display = 'block';
    scrollToBottom();
}

function hideTypingIndicator() {
    typingIndicator.style.display = 'none';
}

// Play notification sound (simple beep)
function playNotificationSound() {
    // Create a simple beep using Web Audio API
    try {
        const audioContext = new (window.AudioContext || window.webkitAudioContext)();
        const oscillator = audioContext.createOscillator();
        const gainNode = audioContext.createGain();
        
        oscillator.connect(gainNode);
        gainNode.connect(audioContext.destination);
        
        oscillator.frequency.value = 800;
        oscillator.type = 'sine';
        
        gainNode.gain.setValueAtTime(0.1, audioContext.currentTime);
        gainNode.gain.exponentialRampToValueAtTime(0.01, audioContext.currentTime + 0.3);
        
        oscillator.start(audioContext.currentTime);
        oscillator.stop(audioContext.currentTime + 0.3);
    } catch (error) {
        console.log('Could not play notification sound:', error);
    }
}

// Start local peer discovery with improved UI (no QR code)
function startLocalPeerDiscovery() {
    // Display your own peer ID with copy functionality
    const peerIdDisplay = document.createElement('div');
    peerIdDisplay.className = 'peer-id-display';
    peerIdDisplay.innerHTML = `
        <div>Your Mesh Network ID</div>
        <div class="peer-id-value">${peerId}</div>
        <button class="copy-btn" id="copyPeerId">Copy ID</button>
    `;
    document.querySelector('.controls').appendChild(peerIdDisplay);
    
    // Add copy functionality
    document.getElementById('copyPeerId').addEventListener('click', () => {
        navigator.clipboard.writeText(peerId).then(() => {
            const copyBtn = document.getElementById('copyPeerId');
            copyBtn.textContent = 'Copied!';
            setTimeout(() => {
                copyBtn.textContent = 'Copy ID';
            }, 2000);
        });
    });
    
    // Setup connection status display
    const meshStatus = document.createElement('div');
    meshStatus.className = 'mesh-status';
    meshStatus.innerHTML = `
        <div class="status-indicator"></div>
        <div>Mesh Mode Active</div>
    `;
    document.querySelector('.controls').appendChild(meshStatus);
    
    // Setup manual peer connection with improved UI
    const peerForm = document.createElement('div');
    peerForm.className = 'peer-form';
    peerForm.innerHTML = `
        <div class="peer-form-header">
            <span class="mesh-icon">📡</span>
            Connect to another device
        </div>
        <div class="peer-connect-container">
            <input type="text" id="peerIdInput" placeholder="Enter the Mesh ID of another device">
            <button id="connectBtn">Connect</button>
        </div>
    `;
    document.querySelector('.controls').appendChild(peerForm);
    
    // Setup connections display
    const connectionsDisplay = document.createElement('div');
    connectionsDisplay.className = 'connections-display';
    connectionsDisplay.innerHTML = `
        <div>Connected devices:</div>
        <div class="connections-count">0</div>
    `;
    document.querySelector('.controls').appendChild(connectionsDisplay);
    
    // Add connection functionality
    document.getElementById('connectBtn').addEventListener('click', () => {
        const peerIdInput = document.getElementById('peerIdInput');
        const peerId = peerIdInput.value.trim();
        
        if (peerId && peerId !== peer.id && !connections[peerId]) {
            // Show connecting status
            const connectBtn = document.getElementById('connectBtn');
            const originalText = connectBtn.textContent;
            connectBtn.textContent = 'Connecting...';
            connectBtn.disabled = true;
            
            // Try to connect
            const conn = peer.connect(peerId);
            handlePeerConnection(conn);
            
            // Reset button after a delay
            setTimeout(() => {
                peerIdInput.value = '';
                connectBtn.textContent = originalText;
                connectBtn.disabled = false;
            }, 2000);
            
            // Add system message
            const systemMessage = {
                id: Date.now(),
                username: 'System',
                content: `Connecting to peer: ${peerId}`,
                timestamp: new Date(),
                isSystem: true,
                channel: currentChannel
            };
            addMessage(systemMessage);
        }
    });
    
    // Add enter key press handler
    document.getElementById('peerIdInput').addEventListener('keypress', (e) => {
        if (e.key === 'Enter') {
            document.getElementById('connectBtn').click();
        }
    });
}

// Update peer count with improved display
function updatePeerCount() {
    const peerCount = Object.keys(connections).length;
    userCount.textContent = peerCount + 1; // +1 for self
    
    // Update connections counter in mesh UI if it exists
    const connectionsCount = document.querySelector('.connections-count');
    if (connectionsCount) {
        connectionsCount.textContent = peerCount;
    }
}

// Switch to mesh networking mode with improved UI
function switchToMeshMode() {
    if (!window.Peer) {
        // Load PeerJS script if not already loaded
        const script = document.createElement('script');
        script.src = 'https://unpkg.com/peerjs@1.4.7/dist/peerjs.min.js';
        script.onload = initializePeerJS;
        document.head.appendChild(script);
    } else {
        initializePeerJS();
    }
}

// Initialize PeerJS for P2P communication with improved UI
function initializePeerJS() {
    isInMeshMode = true;
    updateConnectionStatus('mesh', 'Mesh Network Active');
    
    // Update toggle button
    const meshToggleBtn = document.getElementById('meshToggle');
    meshToggleBtn.textContent = 'Switch to Server Mode';
    meshToggleBtn.classList.add('active');
    
    // Generate a random peer ID with a location prefix for discovery
    peerId = `community-chat-${Math.random().toString(36).substring(2, 15)}`;
    
    // Initialize peer with ICE servers for NAT traversal
    peer = new Peer(peerId, {
        debug: 2,
        config: {
            iceServers: [
                { urls: 'stun:stun.l.google.com:19302' },
                { urls: 'stun:global.stun.twilio.com:3478' }
            ]
        }
    });
    
    // Setup peer event handlers
    peer.on('open', (id) => {
        console.log('My peer ID is: ' + id);
        startLocalPeerDiscovery();
        
        // Update UI to show mesh mode
        connectionModal.style.display = 'none';
        const systemMessage = {
            username: 'System',
            content: '🔄 Switched to mesh network mode. Share your Mesh ID to connect with others without internet!',
            timestamp: new Date(),
            isSystem: true,
            channel: currentChannel
        };
        addMessage(systemMessage);
    });
    
    peer.on('connection', (conn) => {
        handlePeerConnection(conn);
    });
    
    peer.on('error', (err) => {
        console.error('Peer error:', err);
        const systemMessage = {
            username: 'System',
            content: `⚠️ Mesh network error: ${err.type}. Trying to recover...`,
            timestamp: new Date(),
            isSystem: true,
            channel: currentChannel
        };
        addMessage(systemMessage);
    });
}

// Toggle between server and mesh mode with improved UI
function toggleMeshMode() {
    if (isInMeshMode) {
        switchToServerMode();
    } else {
        switchToMeshMode();
    }
}

// Switch back to server mode with improved UI
function switchToServerMode() {
    if (peer) {
        peer.destroy();
    }
    
    connections = {};
    isInMeshMode = false;
    
    // Clean up UI elements
    const controlsDiv = document.querySelector('.controls');
    controlsDiv.innerHTML = '';
    
    // Add mesh toggle button back
    const meshToggle = document.createElement('button');
    meshToggle.id = 'meshToggle';
    meshToggle.className = 'mesh-toggle';
    meshToggle.innerHTML = '<span class="toggle-icon">📡</span> Switch to Mesh Mode';
    meshToggle.addEventListener('click', toggleMeshMode);
    controlsDiv.appendChild(meshToggle);
    
    // Try to reconnect to server
    socket.connect();
    
    // Update UI
    updateConnectionStatus('connecting', 'Connecting to server...');
    
    // Add system message
    const systemMessage = {
        username: 'System',
        content: 'Switched to server mode. Connecting to server...',
        timestamp: new Date(),
        isSystem: true,
        channel: currentChannel
    };
    addMessage(systemMessage);
}

// Initialize mesh networking with improved UI
function initializeMeshNetworking() {
    // Try to connect to server first
    socket.io.on('reconnect_error', (error) => {
        console.log('Reconnection error, attempting to switch to mesh mode:', error);
        if (!isInMeshMode) {
            switchToMeshMode();
        }
    });
    
    // Setup manual mesh mode toggle with improved UI
    const meshToggle = document.createElement('button');
    meshToggle.id = 'meshToggle';
    meshToggle.className = 'mesh-toggle';
    meshToggle.innerHTML = '<span class="toggle-icon">📡</span> Switch to Mesh Mode';
    meshToggle.addEventListener('click', toggleMeshMode);
    document.querySelector('.controls').appendChild(meshToggle);
}

// Add persistent storage for mesh mode
function initializeMeshStorage() {
    // Setup IndexedDB for offline message storage
    const dbName = 'meshChatDB';
    const dbVersion = 1;
    let db;

    const request = indexedDB.open(dbName, dbVersion);

    request.onerror = function(event) {
        console.error('IndexedDB error:', event.target.errorCode);
        // Fall back to localStorage if IndexedDB fails
        setupLocalStorageFallback();
    };

    request.onupgradeneeded = function(event) {
        db = event.target.result;
        
        // Create object stores for messages and peers
        if (!db.objectStoreNames.contains('messages')) {
            const messagesStore = db.createObjectStore('messages', { keyPath: 'id' });
            messagesStore.createIndex('channel', 'channel', { unique: false });
            messagesStore.createIndex('timestamp', 'timestamp', { unique: false });
        }
        
        if (!db.objectStoreNames.contains('peers')) {
            const peersStore = db.createObjectStore('peers', { keyPath: 'id' });
            peersStore.createIndex('lastSeen', 'lastSeen', { unique: false });
        }
    };

    request.onsuccess = function(event) {
        db = event.target.result;
        meshDB = db;
        console.log('IndexedDB initialized for mesh networking');
        
        // Load stored messages into memory
        loadStoredMeshMessages();
    };
}

// Load stored messages from IndexedDB
function loadStoredMeshMessages() {
    if (!meshDB) return;
    
    const transaction = meshDB.transaction(['messages'], 'readonly');
    const store = transaction.objectStore('messages');
    const request = store.getAll();
    
    request.onsuccess = function(event) {
        const messages = event.target.result;
        
        // Group messages by channel
        messages.forEach(message => {
            if (!meshMessageHistory[message.channel]) {
                meshMessageHistory[message.channel] = [];
            }
            meshMessageHistory[message.channel].push(message);
        });
        
        // Sort messages by timestamp
        Object.keys(meshMessageHistory).forEach(channel => {
            meshMessageHistory[channel].sort((a, b) => 
                new Date(a.timestamp) - new Date(b.timestamp)
            );
        });
        
        console.log('Loaded stored mesh messages:', 
            Object.keys(meshMessageHistory).map(k => `${k}: ${meshMessageHistory[k].length}`).join(', ')
        );
    };
}

// Store a message in IndexedDB
function storeMeshMessage(message) {
    if (!meshDB) return;
    
    const transaction = meshDB.transaction(['messages'], 'readwrite');
    const store = transaction.objectStore('messages');
    
    const request = store.put(message);
    
    request.onerror = function(event) {
        console.error('Error storing message:', event.target.errorCode);
    };
}

// Store peer information
function storePeerInfo(peerId, username) {
    if (!meshDB) return;
    
    const transaction = meshDB.transaction(['peers'], 'readwrite');
    const store = transaction.objectStore('peers');
    
    const peerInfo = {
        id: peerId,
        username: username,
        lastSeen: new Date()
    };
    
    const request = store.put(peerInfo);
    
    request.onerror = function(event) {
        console.error('Error storing peer info:', event.target.errorCode);
    };
}

// Get known peers for reconnection attempts
function getKnownPeers() {
    return new Promise((resolve, reject) => {
        if (!meshDB) {
            resolve([]);
            return;
        }
        
        const transaction = meshDB.transaction(['peers'], 'readonly');
        const store = transaction.objectStore('peers');
        const index = store.index('lastSeen');
        
        // Get peers seen in the last 7 days
        const weekAgo = new Date();
        weekAgo.setDate(weekAgo.getDate() - 7);
        
        const range = IDBKeyRange.lowerBound(weekAgo);
        const request = index.getAll(range);
        
        request.onsuccess = function(event) {
            resolve(event.target.result);
        };
        
        request.onerror = function(event) {
            console.error('Error getting known peers:', event.target.errorCode);
            resolve([]);
        };
    });
}

// LocalStorage fallback if IndexedDB is unavailable
function setupLocalStorageFallback() {
    console.log('Using localStorage fallback for mesh storage');
    
    // Load messages from localStorage
    try {
        const storedMessages = localStorage.getItem('meshMessages');
        if (storedMessages) {
            const parsedMessages = JSON.parse(storedMessages);
            meshMessageHistory = parsedMessages;
        }
    } catch (e) {
        console.error('Error loading mesh messages from localStorage:', e);
    }
    
    // Setup periodic saving
    setInterval(() => {
        try {
            localStorage.setItem('meshMessages', JSON.stringify(meshMessageHistory));
        } catch (e) {
            console.error('Error saving mesh messages to localStorage:', e);
            
            // If storage limit reached, trim old messages
            if (e.name === 'QuotaExceededError') {
                trimOldMessages();
                try {
                    localStorage.setItem('meshMessages', JSON.stringify(meshMessageHistory));
                } catch (e2) {
                    console.error('Still cannot save after trimming:', e2);
                }
            }
        }
    }, 30000); // Save every 30 seconds
}

// Trim old messages to free up storage
function trimOldMessages() {
    console.log('Trimming old messages to free up storage');
    
    // Keep only last 20 messages per channel
    Object.keys(meshMessageHistory).forEach(channel => {
        if (meshMessageHistory[channel].length > 20) {
            meshMessageHistory[channel] = meshMessageHistory[channel].slice(-20);
        }
    });
}

// Enhanced peer discovery for mesh networks
function enhancePeerDiscovery() {
    // Auto-reconnect to known peers
    reconnectToKnownPeers();
    
    // Setup WiFi Direct scanning if available
    if (navigator.getNetworkList) {
        setupWiFiDirectDiscovery();
    }
    
    // Setup Bluetooth scanning if available
    if (navigator.bluetooth) {
        setupBluetoothDiscovery();
    }
    
    // Local IP multicast discovery attempt (works on local networks)
    setupLocalNetworkDiscovery();
}

// Try to reconnect to previously known peers
async function reconnectToKnownPeers() {
    console.log('Attempting to reconnect to known peers');
    const knownPeers = await getKnownPeers();
    
    // Try to connect to each known peer
    knownPeers.forEach(peerInfo => {
        if (peerInfo.id !== peer.id && !connections[peerInfo.id]) {
            console.log('Attempting to reconnect to peer:', peerInfo.id);
            const conn = peer.connect(peerInfo.id);
            handlePeerConnection(conn);
        }
    });
}

// Setup local network discovery using a simple polling mechanism
function setupLocalNetworkDiscovery() {
    // Broadcast own peer ID on local network if server available
    const broadcastInterval = setInterval(() => {
        if (!isInMeshMode) {
            clearInterval(broadcastInterval);
            return;
        }
        
        // Send to server for relay if connected
        if (socket.connected) {
            socket.emit('meshPeerAnnounce', { 
                peerId: peer.id,
                username: username
            });
        }
    }, 30000);
    
    // Listen for peer announcements
    socket.on('meshPeerDiscovered', data => {
        if (isInMeshMode && data.peerId !== peer.id && !connections[data.peerId]) {
            console.log('Discovered peer through server relay:', data.peerId);
            const conn = peer.connect(data.peerId);
            handlePeerConnection(conn);
        }
    });
}

// Initialize application when DOM is loaded
document.addEventListener('DOMContentLoaded', init);

// Handle page visibility for notifications
document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
        lastActivity = Date.now();
    }
});

// Prevent form submission
document.addEventListener('submit', (e) => {
    e.preventDefault();
});
