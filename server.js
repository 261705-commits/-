const express = require('express');
const http = require('http');
const path = require('path');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
    cors: { origin: '*' }
});

// public 폴더의 정적 파일(index.html) 제공
app.use(express.static(path.join(__dirname, 'public')));

// 4자리 랜덤 방 코드 생성
function generateRoomCode() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let code = '';
    for (let i = 0; i < 4; i++) {
        code += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return code;
}

// 활성 게임 방 목록 관리
const rooms = new Map();

io.on('connection', (socket) => {
    console.log(`[접속] ${socket.id}`);

    // 1. 온라인 방 만들기 (방장 = 1P)
    socket.on('createRoom', ({ skinId, skillId, useDeuce }) => {
        let code = generateRoomCode();
        while (rooms.has(code)) {
            code = generateRoomCode();
        }

        const room = {
            code,
            hostId: socket.id,
            guestId: null,
            useDeuce: useDeuce !== false,
            hostLoadout: { skinId: skinId || 'classic', skillId: skillId || 'timestop' },
            guestLoadout: { skinId: 'aqua', skillId: 'icesmash' }
        };

        rooms.set(code, room);
        socket.join(code);
        socket.roomCode = code;
        socket.role = 1;

        socket.emit('roomCreated', { code, role: 1 });
    });

    // 2. 방 코드로 입장하기 (참가자 = 2P)
    socket.on('joinRoom', ({ code, skinId, skillId }) => {
        const cleanCode = (code || '').trim().toUpperCase();
        const room = rooms.get(cleanCode);

        if (!room) {
            socket.emit('joinError', '존재하지 않는 방 코드입니다.');
            return;
        }
        if (room.guestId) {
            socket.emit('joinError', '이미 인원이 가득 찬 방입니다.');
            return;
        }

        room.guestId = socket.id;
        room.guestLoadout = { skinId: skinId || 'aqua', skillId: skillId || 'icesmash' };

        socket.join(cleanCode);
        socket.roomCode = cleanCode;
        socket.role = 2;

        // 방장과 참가자 양쪽에 매치 시작 신호 및 서로의 스킨/스킬 정보 전달
        io.to(cleanCode).emit('matchReady', {
            code: cleanCode,
            useDeuce: room.useDeuce,
            p1: room.hostLoadout,
            p2: room.guestLoadout
        });
    });

    // 3. 2P(게스트)의 조작 입력을 1P(방장)에게 실시간 전달
    socket.on('guestInput', (input) => {
        if (!socket.roomCode) return;
        socket.to(socket.roomCode).emit('remoteInput', input);
    });

    // 4. 1P(방장)가 연산한 게임 전체 스냅샷(플레이어/공/점수/이펙트)을 2P에게 동기화
    socket.on('syncState', (snapshot) => {
        if (!socket.roomCode) return;
        socket.to(socket.roomCode).emit('stateUpdated', snapshot);
    });

    // 5. 재대결 요청 동기화
    socket.on('requestRematch', () => {
        if (!socket.roomCode) return;
        io.to(socket.roomCode).emit('rematchStarted');
    });

    // 6. 연결 종료 처리
    socket.on('disconnect', () => {
        console.log(`[퇴장] ${socket.id}`);
        if (socket.roomCode) {
            const room = rooms.get(socket.roomCode);
            if (room) {
                socket.to(socket.roomCode).emit('opponentLeft');
                rooms.delete(socket.roomCode);
            }
        }
    });
});

// Render 환경변수 PORT 자동 바인딩
const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log(`🏐 썬더 비치 발리볼 온라인 서버 실행 중: http://localhost:${PORT}`);
});