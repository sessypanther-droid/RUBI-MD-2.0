import makeWASocket, {
    Browsers,
    DisconnectReason,
    useMultiFileAuthState
} from '@whiskeysockets/baileys';

import P from 'pino';
import http from 'node:http';
import { mkdir, readdir, rm } from 'node:fs/promises';
import { handleRubiCommand } from './commands.js';

const BOT_NAME = 'RUBI MD 2.0';
const PREFIX = '.';
const SESSION_DIR = './session';
const PORT = process.env.PORT || 8080;
// People need this password to pair a number.
const PAIR_PASSWORD = process.env.PAIR_PASSWORD || '';
const MAX_USERS = Number(process.env.MAX_USERS) || 20;
const PAIR_TIMEOUT = 3 * 60 * 1000;

const bots = new Map(); // phone number -> bot
const attempts = new Map(); // visitor IP -> request count

const isLinked = (creds) => Boolean(creds.registered || creds.account);

async function removeBot(number) {
    const bot = bots.get(number);
    if (!bot) return;
    bots.delete(number);
    clearTimeout(bot.timer);
    bot.fail?.(new Error('Pairing failed. Please try again.'));
    bot.sock?.end();
    await rm(`${SESSION_DIR}/${number}`, { recursive: true, force: true });
}

async function connect(number, bot) {
    const { state, saveCreds } =
        await useMultiFileAuthState(`${SESSION_DIR}/${number}`);
    if (bots.get(number) !== bot) return;

    const sock = makeWASocket({
        auth: state,
        logger: P({ level: 'silent' }),
        // Pairing codes are rejected for custom browser names.
        browser: Browsers.ubuntu('Chrome')
    });
    bot.sock = sock;

    sock.ev.on('creds.update', () => saveCreds().catch(console.error));

    sock.ev.on('connection.update', async ({ connection, lastDisconnect, qr }) => {
        if (bots.get(number) !== bot) return;

        if (qr && bot.send && !isLinked(state.creds)) {
            const send = bot.send;
            bot.send = null;
            try {
                send(await sock.requestPairingCode(number));
            } catch (error) {
                console.error('Pairing code error:', error.message);
                await removeBot(number);
            }
        }

        if (connection === 'open') {
            clearTimeout(bot.timer);
            console.log(`🔥 ${BOT_NAME} CONNECTED! (…${number.slice(-4)})`);
        }

        if (connection === 'close') {
            const code = lastDisconnect?.error?.output?.statusCode;

            // WhatsApp asks for a restart right after a successful pairing.
            const retry = code === DisconnectReason.restartRequired ||
                (isLinked(state.creds) && code !== DisconnectReason.loggedOut);

            if (retry) {
                setTimeout(() => startBot(number, bot), 3000);
            } else {
                console.log(`Removed …${number.slice(-4)} (not linked or logged out).`);
                await removeBot(number);
            }
        }
    });

    sock.ev.on('messages.upsert', async ({ messages, type }) => {
        if (type !== 'notify') return;

        for (const msg of messages) {
            if (!msg.message || msg.key.fromMe) continue;

            const jid = msg.key.remoteJid;

            const body =
                msg.message.conversation ||
                msg.message.extendedTextMessage?.text ||
                '';

            if (!body.startsWith(PREFIX)) continue;

            const command = body
                .slice(PREFIX.length)
                .trim()
                .split(/\s+/)[0]
                .toLowerCase();

            try {
                switch (command) {

                    case 'menu':
                        await sock.sendMessage(jid, {
                            text: `
╭━━━━━━━━━━━━━━━━━━╮
       🔥 ${BOT_NAME}
╰━━━━━━━━━━━━━━━━━━╯

👑 OWNER : RUBI
⚡ PREFIX : .

📌 GENERAL
┃ .menu
┃ .ping
┃ .alive
┃ .owner
┃ .help

📌 TOOLS
┃ .sticker
┃ .toimg
┃ .qr

📌 FUN
┃ .joke
┃ .fact

📌 GROUP COMMANDS
┃ .kick @user
┃ .add <number>
┃ .promote @user
┃ .demote @user
┃ .tagall [message]
┃ .hidetag [message]
┃ .tagadmin
┃ .warn @user
┃ .unwarn @user
┃ .mute
┃ .unmute
┃ .lock
┃ .unlock
┃ .groupinfo
┃ .admins
┃ .members

━━━━━━━━━━━━━━━━━━
       POWERED BY RUBI
`
                        }, { quoted: msg });
                        break;

                    case 'ping':
                        await sock.sendMessage(jid, {
                            text: '🏓 PONG!\n🔥 RUBI MD 2.0 is running.'
                        }, { quoted: msg });
                        break;

                    case 'alive':
                        await sock.sendMessage(jid, {
                            text: `✅ ${BOT_NAME} IS ONLINE!\n⚡ Status: Active`
                        }, { quoted: msg });
                        break;

                    case 'owner':
                        await sock.sendMessage(jid, {
                            text: '👑 OWNER: RUBI'
                        }, { quoted: msg });
                        break;

                    case 'help':
                        await sock.sendMessage(jid, {
                            text: '🔥 Use .menu to see all commands.'
                        }, { quoted: msg });
                        break;

                    default:
                        await handleRubiCommand(sock, msg);
                        break;
                }
            } catch (error) {
                console.error('Command error:', error);
            }
        }
    });
}

async function startBot(number, bot) {
    if (bots.get(number) !== bot) return;
    try {
        await connect(number, bot);
    } catch (error) {
        console.error('Start error:', error.message);
        await removeBot(number);
    }
}

function requestCode(number) {
    if (bots.has(number)) {
        throw new Error('This number is already linked or waiting for its code. Try again in 3 minutes.');
    }
    if (bots.size >= MAX_USERS) throw new Error('The bot is full.');

    const bot = {};
    bots.set(number, bot);

    return new Promise((resolve, reject) => {
        const wait = setTimeout(() => removeBot(number), 30000);
        bot.fail = (error) => { clearTimeout(wait); reject(error); };
        bot.send = (code) => {
            clearTimeout(wait);
            bot.fail = null;
            // Forget the number if the code is never entered.
            bot.timer = setTimeout(() => removeBot(number), PAIR_TIMEOUT);
            resolve(code);
        };
        startBot(number, bot);
    });
}

function page(message = '') {
    return `<!doctype html>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${BOT_NAME}</title>
<style>
  body { font: 16px system-ui, sans-serif; background: #111b21; color: #e9edef; max-width: 340px; margin: 48px auto; padding: 0 20px; }
  input, button { box-sizing: border-box; width: 100%; padding: 12px; margin: 6px 0 14px; border: 0; border-radius: 8px; font: inherit; }
  button { background: #00a884; color: #fff; font-weight: 600; cursor: pointer; }
  .msg { background: #202c33; padding: 14px; border-radius: 8px; }
  .code { font-size: 32px; letter-spacing: 4px; font-weight: 700; }
</style>
<h1>🔥 ${BOT_NAME}</h1>
${message ? `<div class="msg">${message}</div>` : ''}
<form method="post" action="/pair">
  <label>WhatsApp number with country code
    <input name="number" inputmode="tel" placeholder="94 7X XXX XXXX" required></label>
  <label>Password
    <input name="password" type="password" required></label>
  <button>Get pairing code</button>
</form>`;
}

function tooMany(ip) {
    const count = (attempts.get(ip) || 0) + 1;
    attempts.set(ip, count);
    return count > 5;
}
setInterval(() => attempts.clear(), 10 * 60 * 1000);

async function pair(req) {
    let body = '';
    for await (const chunk of req) {
        body += chunk;
        if (body.length > 1000) throw new Error('Request too large.');
    }

    if (tooMany(req.headers['x-real-ip'] || req.socket.remoteAddress)) {
        throw new Error('Too many tries. Wait 10 minutes.');
    }

    const form = new URLSearchParams(body);
    if (!PAIR_PASSWORD) throw new Error('Pairing is off until PAIR_PASSWORD is set.');
    if (form.get('password') !== PAIR_PASSWORD) throw new Error('Wrong password.');

    const number = (form.get('number') || '').replace(/\D/g, '');
    if (!/^[1-9]\d{7,14}$/.test(number)) {
        throw new Error('Enter the number with its country code, without a leading 0.');
    }

    const code = await requestCode(number);
    return `<div class="code">${code}</div>
On your phone: WhatsApp &gt; Linked devices &gt; Link a device &gt; Link with phone number instead. Enter the code within 3 minutes.`;
}

const server = http.createServer(async (req, res) => {
    let message = '';
    if (req.method === 'POST' && req.url === '/pair') {
        try {
            message = await pair(req);
        } catch (error) {
            message = error.message;
        }
    }
    res.writeHead(200, {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'no-store'
    });
    res.end(page(message));
});

// Reconnect everyone who paired before this restart.
async function restore() {
    await mkdir(SESSION_DIR, { recursive: true });
    for (const entry of await readdir(SESSION_DIR, { withFileTypes: true })) {
        if (!entry.isDirectory() || !/^\d+$/.test(entry.name)) continue;
        const { state } = await useMultiFileAuthState(`${SESSION_DIR}/${entry.name}`);
        if (!isLinked(state.creds)) {
            await rm(`${SESSION_DIR}/${entry.name}`, { recursive: true, force: true });
            continue;
        }
        const bot = {};
        bots.set(entry.name, bot);
        startBot(entry.name, bot);
    }
}

await restore();
server.listen(PORT, '0.0.0.0', () => console.log(`Pairing page on port ${PORT}`));
