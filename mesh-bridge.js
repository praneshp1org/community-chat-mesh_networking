// mesh-bridge.js
// This module creates a bridge between different mesh networks
// It can be used to extend the range of the mesh network or to
// bridge between different local networks

const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const path = require('path');
const fs = require('fs');
const { Peer } = require('peerjs');
const wrtc = require('wrtc'); // For Node.js WebRTC support

// Configuration
const config = {
    // Bridge settings
    bridgeId: `bridge-${Math.random().toString(36).substring(2, 8)}`,
    port: process.env.PORT || 3001,
    dataDir: path.join(__dirname, 'bridge-data'),
    
    // PeerJS settings
    peerConfig: {
        host: 'localhost',
        port: 9000,
        path: '/myapp',
        debug: 2,
        config: {
            iceServers: [
                { urls: 'stun:stun.l.google.com:19302' },
                { urls: 'stun:global.stun.twilio.com:3478' }
            ]
        }
    },
    
    // Known hubs to try connecting to
    knownHubs: []
};

// Create data directory
if (!fs.existsSync(config.dataDir)) {
    fs.mkdirSync(config.dataDir, { recursive: true });
}

// Load known hubs if they exist
const hubsFile = path.join(config.dataDir, 'known-hubs.json');
if (fs.existsSync(hubsFile)) {
    try {
        config.knownHubs = JSON.parse(fs.readFileSync(hubsFile, 'utf8'));
        console.log(`Loaded ${config.knownHubs.length} known hubs`);
    } catch (err) {
        console.error('Error loading known hubs:', err);
    }
}

// Setup express app
const app = express();
const server = http.createServer(app);
const io = socketIo(server);

// Serve static files for admin panel
app.use(express.static(path.join(__dirname, 'public')));
app.use(express.json());

// Store connections and message history
const connections = {};
const messageCache = [];
const MAX_CACHE_SIZE = 1000;

// Create the admin panel UI
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'bridge-admin.html'));
});

// API endpoints for the admin panel
app.get('/api/stats', (req, res) => {
    res.json({
        bridgeId: config.bridgeId,
        uptime: process.uptime(),
        connections: Object.keys(connections).length,
        messagesRelayed: messageCache.length,
        knownHubs: config.knownHubs
    });
});

app.post('/api/connect', (req, res) => {
    const { peerId } = req.body;
    
    if (!peerId) {
        return res.status(400).json({ error: 'Peer ID is required' });
    }
    
    // Add to known hubs if not already there
    if (!config.knownHubs.includes(peerId)) {
        config.knownHubs.push(peerId);
        savePeerList();
    }
    
    // Try to connect
    connectToPeer(peerId)
        .then(() => res.json({ success: true }))
        .catch(err => res.status(500).json({ error: err.message }));
});

// WebSocket for real-time bridge monitoring
io.on('connection', (socket) => {
    console.log('Admin panel connected');
    
    // Send initial state
    socket.emit('stats', {
        connections: Object.keys(connections).length,
        messageCache: messageCache.slice(-20) // Last 20 messages
    });
    
    // Handle disconnect
    socket.on('disconnect', () => {
        console.log('Admin panel disconnected');
    });
});

// Initialize peer for mesh networking
let peer;

function initPeer() {
    peer = new Peer(config.bridgeId, {
        ...config.peerConfig,
        wrtc // Node.js WebRTC implementation
    });
    
    peer.on('open', (id) => {
        console.log(`Bridge peer ID: ${id}`);
        io.emit('bridgeStatus', { status: 'connected', id });
        
        // Connect to known hubs
        config.knownHubs.forEach(hubId => {
            connectToPeer(hubId).catch(() => {});
        });
    });
    
    peer.on('connection', (conn) => {
        handleConnection(conn);
    });
    
    peer.on('error', (err) => {
        console.error('Peer error:', err);
        io.emit('bridgeStatus', { 
            status: 'error', 
            message: err.message || err.type 
        });
        
        // Attempt to reconnect after delay
        setTimeout(initPeer, 30000);
    });
}

// Connect to a peer
function connectToPeer(peerId) {
    return new Promise((resolve, reject) => {
        if (!peer) {
            return reject(new Error('Bridge peer not initialized'));
        }
        
        if (connections[peerId]) {
            return resolve(); // Already connected
        }
        
        console.log(`Connecting to peer: ${peerId}`);
        const conn = peer.connect(peerId);
        
        // Set timeout for connection
        const timeout = setTimeout(() => {
            if (!connections[peerId]) {
                reject(new Error('Connection timeout'));
            }
        }, 10000);
        
        conn.on('open', () => {
            clearTimeout(timeout);
            handleConnection(conn);
            resolve();
        });
        
        conn.on('error', (err) => {
            clearTimeout(timeout);
            console.error(`Connection error with ${peerId}:`, err);
            reject(err);
        });
    });
}

// Handle a new connection
function handleConnection(conn) {
    console.log(`New connection: ${conn.peer}`);
    connections[conn.peer] = conn;
    io.emit('connectionUpdate', { count: Object.keys(connections).length });
    
    // Send bridge info
    conn.send({
        type: 'bridge-info',
        id: config.bridgeId,
        timestamp: new Date().toISOString()
    });
    
    conn.on('data', (data) => {
        handleData(data, conn);
    });
    
    conn.on('close', () => {
        console.log(`Connection closed: ${conn.peer}`);
        delete connections[conn.peer];
        io.emit('connectionUpdate', { count: Object.keys(connections).length });
    });
    
    conn.on('error', (err) => {
        console.error(`Connection error with ${conn.peer}:`, err);
        delete connections[conn.peer];
        io.emit('connectionUpdate', { count: Object.keys(connections).length });
    });
}

// Handle incoming data
function handleData(data, sourceConn) {
    // Skip if not a message or already seen (prevent loops)
    if (data.type !== 'message' || messageExists(data.message?.id)) {
        return;
    }
    
    // Cache and relay the message
    cacheMessage(data.message);
    io.emit('newMessage', data.message);
    
    // Relay to all other connections
    Object.values(connections).forEach(conn => {
        if (conn.peer !== sourceConn.peer) {
            conn.send(data);
        }
    });
}

// Check if message already exists in cache
function messageExists(messageId) {
    return messageCache.some(msg => msg.id === messageId);
}

// Cache a message
function cacheMessage(message) {
    messageCache.push(message);
    
    // Keep cache size in check
    if (messageCache.length > MAX_CACHE_SIZE) {
        messageCache.shift();
    }
}

// Save peer list to file
function savePeerList() {
    fs.writeFile(
        path.join(config.dataDir, 'known-hubs.json'),
        JSON.stringify(config.knownHubs),
        'utf8',
        (err) => {
            if (err) {
                console.error('Error saving peer list:', err);
            }
        }
    );
}

// Create admin panel HTML
fs.mkdirSync(path.join(__dirname, 'public'), { recursive: true });
fs.writeFileSync(
    path.join(__dirname, 'public', 'bridge-admin.html'),
    `
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Mesh Network Bridge Admin</title>
    <style>
        body { font-family: -apple-system, system-ui, sans-serif; margin: 0; padding: 0; background: #f5f7fa; }
        .container { max-width: 900px; margin: 0 auto; padding: 20px; }
        .header { background: #3498db; color: white; padding: 20px; border-radius: 5px; margin-bottom: 20px; }
        .card { background: white; border-radius: 5px; padding: 20px; margin-bottom: 20px; box-shadow: 0 2px 4px rgba(0,0,0,0.1); }
        .status { display: inline-block; width: 10px; height: 10px; border-radius: 50%; margin-right: 5px; }
        .status.connected { background: #2ecc71; }
        .status.disconnected { background: #e74c3c; }
        h1, h2 { margin-top: 0; }
        .stats { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
        .stats div { padding: 15px; background: #f8f9fa; border-radius: 5px; }
        .stats strong { display: block; margin-bottom: 5px; color: #7f8c8d; font-size: 0.9em; }
        input, button { padding: 10px; margin: 5px 0; font-size: 16px; }
        button { background: #3498db; color: white; border: none; border-radius: 5px; cursor: pointer; }
        button:hover { background: #2980b9; }
        .messages { height: 300px; overflow-y: auto; padding: 10px; background: #f8f9fa; border-radius: 5px; margin-top: 10px; }
        .message { padding: 8px; margin: 5px 0; background: white; border-radius: 5px; box-shadow: 0 1px 2px rgba(0,0,0,0.05); }
        .connections { margin-top: 10px; }
        .log { font-family: monospace; height: 100px; overflow-y: auto; background: #2c3e50; color: #ecf0f1; padding: 10px; border-radius: 5px; margin-top: 10px; }
    </style>
</head>
<body>
    <div class="container">
        <div class="header">
            <h1>📡 Mesh Network Bridge Admin</h1>
            <div class="bridge-status">
                <span class="status disconnected"></span>
                <span id="status-text">Initializing...</span>
            </div>
        </div>
        
        <div class="card">
            <h2>Bridge Status</h2>
            <div class="stats">
                <div><strong>BRIDGE ID</strong> <span id="bridge-id">Loading...</span></div>
                <div><strong>UPTIME</strong> <span id="uptime">0s</span></div>
                <div><strong>CONNECTIONS</strong> <span id="connection-count">0</span></div>
                <div><strong>MESSAGES RELAYED</strong> <span id="messages-count">0</span></div>
            </div>
        </div>
        
        <div class="card">
            <h2>Connect to Peer</h2>
            <div>
                <input type="text" id="peer-id" placeholder="Enter peer ID">
                <button id="connect-btn">Connect</button>
            </div>
            <div class="messages" id="messages">
                <div class="message system">System messages will appear here</div>
            </div>
        </div>
        
        <div class="card">
            <h2>Known Hubs</h2>
            <div id="known-hubs">
                <div>Loading...</div>
            </div>
        </div>
        
        <div class="card">
            <h2>System Log</h2>
            <div class="log" id="log"></div>
        </div>
    </div>
    
    <script src="/socket.io/socket.io.js"></script>
    <script>
        // Connect to WebSocket
        const socket = io();
        
        // DOM elements
        const statusText = document.getElementById('status-text');
        const statusDot = document.querySelector('.status');
        const bridgeId = document.getElementById('bridge-id');
        const uptime = document.getElementById('uptime');
        const connectionCount = document.getElementById('connection-count');
        const messagesCount = document.getElementById('messages-count');
        const peerIdInput = document.getElementById('peer-id');
        const connectBtn = document.getElementById('connect-btn');
        const messagesContainer = document.getElementById('messages');
        const knownHubsContainer = document.getElementById('known-hubs');
        const logContainer = document.getElementById('log');
        
        // Format time
        function formatUptime(seconds) {
            const hours = Math.floor(seconds / 3600);
            const minutes = Math.floor((seconds % 3600) / 60);
            const secs = Math.floor(seconds % 60);
            
            return \`\${hours}h \${minutes}m \${secs}s\`;
        }
        
        // Add message to container
        function addMessage(message) {
            const el = document.createElement('div');
            el.className = 'message';
            el.textContent = \`[\${new Date().toLocaleTimeString()}] \${message.username}: \${message.content}\`;
            messagesContainer.appendChild(el);
            messagesContainer.scrollTop = messagesContainer.scrollHeight;
        }
        
        // Add log entry
        function log(message) {
            const el = document.createElement('div');
            el.textContent = \`[\${new Date().toLocaleTimeString()}] \${message}\`;
            logContainer.appendChild(el);
            logContainer.scrollTop = logContainer.scrollHeight;
        }
        
        // Fetch initial stats
        fetch('/api/stats')
            .then(res => res.json())
            .then(data => {
                bridgeId.textContent = data.bridgeId;
                uptime.textContent = formatUptime(data.uptime);
                connectionCount.textContent = data.connections;
                
                // Update known hubs
                knownHubsContainer.innerHTML = '';
                data.knownHubs.forEach(hub => {
                    const el = document.createElement('div');
                    el.textContent = hub;
                    knownHubsContainer.appendChild(el);
                });
                
                // Update every second
                setInterval(() => {
                    fetch('/api/stats')
                        .then(res => res.json())
                        .then(data => {
                            uptime.textContent = formatUptime(data.uptime);
                        });
                }, 1000);
            });
        
        // Connect to peer
        connectBtn.addEventListener('click', () => {
            const peerId = peerIdInput.value.trim();
            if (!peerId) return;
            
            log(\`Connecting to peer: \${peerId}\`);
            
            fetch('/api/connect', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ peerId })
            })
            .then(res => res.json())
            .then(data => {
                if (data.success) {
                    log(\`Connected to peer: \${peerId}\`);
                    peerIdInput.value = '';
                } else {
                    log(\`Error connecting to peer: \${data.error}\`);
                }
            })
            .catch(err => {
                log(\`Error connecting to peer: \${err.message}\`);
            });
        });
        
        // Handle socket events
        socket.on('connect', () => {
            log('Connected to bridge server');
        });
        
        socket.on('disconnect', () => {
            statusDot.className = 'status disconnected';
            statusText.textContent = 'Disconnected';
            log('Disconnected from bridge server');
        });
        
        socket.on('bridgeStatus', (data) => {
            if (data.status === 'connected') {
                statusDot.className = 'status connected';
                statusText.textContent = \`Connected (\${data.id})\`;
                bridgeId.textContent = data.id;
                log('Bridge connected');
            } else {
                statusDot.className = 'status disconnected';
                statusText.textContent = \`Error: \${data.message}\`;
                log(\`Bridge error: \${data.message}\`);
            }
        });
        
        socket.on('connectionUpdate', (data) => {
            connectionCount.textContent = data.count;
            log(\`Connection count updated: \${data.count}\`);
        });
        
        socket.on('newMessage', (message) => {
            addMessage(message);
            messagesCount.textContent = parseInt(messagesCount.textContent) + 1;
        });
        
        socket.on('stats', (data) => {
            connectionCount.textContent = data.connections;
            messagesCount.textContent = data.messageCache.length;
            
            // Display recent messages
            messagesContainer.innerHTML = '';
            data.messageCache.forEach(msg => {
                addMessage(msg);
            });
            
            log('Received initial stats');
        });
    </script>
</body>
</html>
`);

// Start server
server.listen(config.port, () => {
    console.log(`
╔═════════════════════════════════════════════╗
║  🔄 COMMUNITY CHAT - MESH NETWORK BRIDGE    ║
╠═════════════════════════════════════════════╣
║                                             ║
║  Admin interface: http://localhost:${config.port}      ║
║  Bridge ID: ${config.bridgeId}           ║
║                                             ║
║  This bridge helps extend the range of      ║
║  your mesh network by relaying messages     ║
║  between separate mesh networks.            ║
║                                             ║
╚═════════════════════════════════════════════╝
`);

    // Initialize peer
    initPeer();
});

// Graceful shutdown
process.on('SIGINT', () => {
    console.log('\nShutting down bridge...');
    if (peer) {
        peer.destroy();
    }
    server.close(() => {
        console.log('Bridge stopped');
        process.exit(0);
    });
});