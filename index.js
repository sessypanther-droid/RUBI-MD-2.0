
import makeWASocket, {
    DisconnectReason,
    useMultiFileAuthState
} from '@whiskeysockets/baileys';

import P from 'pino';

const BOT_NAME = 'RUBI MD 2.0';
const PREFIX = '.';

async function startBot() {
    const { state, saveCreds } =
        await useMultiFileAuthState('./session');

    const sock = makeWASocket({
        auth: state,
        logger: P({ level: 'silent' }),
        browser: [BOT_NAME, 'Chrome', '2.0.0']
    });

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', async (update) => {
        const { connection, lastDisconnect } = update;

        if (connection === 'open') {
            console.log(`🔥 ${BOT_NAME} CONNECTED!`);
        }

        if (connection === 'close') {
            const code =
                lastDisconnect?.error?.output?.statusCode;

            if (code !== DisconnectReason.loggedOut) {
                console.log('Reconnecting...');
                startBot();
            } else {
                console.log('Please link WhatsApp again.');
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
                }
            } catch (error) {
                console.error('Command error:', error);
            }
        }
    });
}

startBot().catch(console.error);
