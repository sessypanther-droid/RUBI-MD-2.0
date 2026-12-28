import makeWASocket, {
    Browsers,
    DisconnectReason,
    useMultiFileAuthState
} from '@whiskeysockets/baileys';

import P from 'pino';

const BOT_NAME = 'RUBI MD 2.0';
const PREFIX = '.';
// WhatsApp number to link: digits only, with country code.
const PHONE_NUMBER = (process.env.PHONE_NUMBER || '').replace(/\D/g, '');

async function startBot() {
    const { state, saveCreds } =
        await useMultiFileAuthState('./session');

    const sock = makeWASocket({
        auth: state,
        logger: P({ level: 'silent' }),
        // Pairing codes are rejected for custom browser names.
        browser: Browsers.ubuntu('Chrome')
    });

    sock.ev.on('creds.update', saveCreds);

    let pairingRequested = false;

    sock.ev.on('connection.update', async (update) => {
        const { connection, lastDisconnect, qr } = update;

        // A qr update means this session is not linked yet.
        if (qr && !sock.authState.creds.registered) {
            if (!PHONE_NUMBER) {
                console.log('Not linked. Set PHONE_NUMBER (with country code) to get a pairing code.');
            } else if (!pairingRequested) {
                pairingRequested = true;
                try {
                    const code = await sock.requestPairingCode(PHONE_NUMBER);
                    console.log(`Pairing code: ${code}`);
                    console.log('WhatsApp > Linked devices > Link a device > Link with phone number instead');
                } catch (error) {
                    pairingRequested = false;
                    console.error('Pairing code error:', error.message);
                }
            }
        }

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

