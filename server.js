const express = require('express');
const http = require('http');
const { Server } = require("socket.io");
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, 'public')));

let players = {}; 
let gameActive = false;
let drawSignalTime = 0;
let signalTimeout = null;

io.on('connection', (socket) => {
    console.log(`[连接] 新的挑战者接入: ${socket.id}`);

    // 1. 加入游戏
    socket.on('join_game', (data) => {
        // 如果是重连或者是新加入
        if (!players[socket.id]) {
            if (Object.keys(players).length >= 2) {
                socket.emit('error_msg', '房间已满，请旁观或稍后');
                return;
            }
        }
        
        // 更新或创建玩家信息
        players[socket.id] = {
            id: socket.id,
            name: data.name || `牛仔${socket.id.substr(0,4)}`,
            color: data.color || '#5a3a28',
            isReady: false
        };

        console.log(`[加入] 玩家 ${players[socket.id].name} 已登记`);
        io.emit('update_lobby', Object.values(players));
    });

    // 2. 准备 (重点修复这里)
    socket.on('player_ready', () => {
        console.log(`[请求] 收到准备请求: ${socket.id}`);
        
        const player = players[socket.id];
        
        // --- 核心修复开始 ---
        if (!player) {
            console.log(`[异常] 找不到玩家 ${socket.id}，可能服务器已重启`);
            socket.emit('error_msg', '服务器连接已重置，请重新加入');
            socket.emit('force_reload'); // 踢回首页
            return;
        }
        // --- 核心修复结束 ---

        player.isReady = !player.isReady;
        console.log(`[状态] 玩家 ${player.name} 准备状态: ${player.isReady}`);
        
        io.emit('update_lobby', Object.values(players));
        checkStart();
    });

    // 3. 开火
    socket.on('fire', () => {
        if (!gameActive) return;
        
        const opponent = Object.values(players).find(p => p.id !== socket.id);
        // 防止单人测试报错
        if (!opponent) {
             finishGame(socket.id, socket.id, 'win', 'success'); // 这种情况下直接算赢
             return;
        }

        const now = Date.now();
        if (now >= drawSignalTime && drawSignalTime !== 0) {
            finishGame(socket.id, opponent.id, 'win', 'success');
        } else {
            finishGame(opponent.id, socket.id, 'win', 'foul');
        }
    });

    socket.on('disconnect', () => {
        console.log(`[断开] ${socket.id} 离开了`);
        delete players[socket.id];
        
        // 重置游戏状态
        gameActive = false;
        clearTimeout(signalTimeout);
        for (let id in players) { players[id].isReady = false; }
        
        io.emit('reset_game');
        io.emit('update_lobby', Object.values(players));
    });
});

function checkStart() {
    const pList = Object.values(players);
    if (pList.length === 2 && pList.every(p => p.isReady)) {
        console.log('[游戏] 双方准备就绪，即将开始...');
        startGame();
    }
}

function startGame() {
    gameActive = true;
    drawSignalTime = 0;
    io.emit('game_start'); 
    
    const delay = Math.floor(Math.random() * 4000) + 2000;
    signalTimeout = setTimeout(() => {
        if (Object.keys(players).length < 2) return;
        drawSignalTime = Date.now();
        io.emit('signal', 'DRAW!!!');
        console.log('[信号] 拔枪信号已发出！');
    }, delay);
}

function finishGame(winnerId, loserId, result, reason) {
    gameActive = false;
    io.to(winnerId).emit('game_over', { result: 'win', reason: reason });
    io.to(loserId).emit('game_over', { result: 'lose', reason: reason === 'foul' ? 'self_foul' : 'slow' });

    setTimeout(() => {
        for (let id in players) { players[id].isReady = false; }
        io.emit('reset_game');
        io.emit('update_lobby', Object.values(players));
    }, 3000);
}

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log(`>>> 西部决斗服务器运行中: 端口 ${PORT} <<<`);
});