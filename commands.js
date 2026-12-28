
const PREFIX = ".";
const BOT_NAME = "RUBI MD 2.0";
const DEVELOPER = "SAVI DEV";

// Temporary warning storage
const warnings = new Map();

function getText(m) {
  const msg = m.message || {};
  return (
    msg.conversation ||
    msg.extendedTextMessage?.text ||
    msg.imageMessage?.caption ||
    msg.videoMessage?.caption ||
    msg.documentMessage?.caption ||
    ""
  );
}

function getContext(m) {
  return (
    m.message?.extendedTextMessage?.contextInfo ||
    m.message?.imageMessage?.contextInfo ||
    m.message?.videoMessage?.contextInfo ||
    {}
  );
}

function digitsOnly(value) {
  return String(value || "").replace(/\D/g, "");
}

function getTarget(m, args) {
  const context = getContext(m);
  const mentioned = context.mentionedJid?.[0];
  const quoted = context.participant;

  if (mentioned) return mentioned;
  if (quoted) return quoted;

  const number = digitsOnly(args[0]);
  if (number.length >= 7 && number.length <= 15) {
    return number + "@s.whatsapp.net";
  }
  return null;
}

function getNumber(jid) {
  return jid?.split("@")[0]?.split(":")[0] || "";
}

async function send(sock, jid, text, quoted) {
  return sock.sendMessage(jid, { text }, { quoted });
}

async function isGroupAdmin(sock, jid, user) {
  const metadata = await sock.groupMetadata(jid);
  const participant = metadata.participants.find(
    p => p.id === user || p.jid === user
  );
  return {
    metadata,
    isAdmin: ["admin", "superadmin"].includes(participant?.admin)
  };
}

export async function handleRubiCommand(sock, m) {
  try {
    if (!m.message || m.key.fromMe) return;

    const jid = m.key.remoteJid;
    const sender = m.key.participant || jid;
    const isGroup = jid.endsWith("@g.us");

    const body = getText(m).trim();
    if (!body.startsWith(PREFIX)) return;

    const [command, ...args] = body
      .slice(PREFIX.length)
      .trim()
      .split(/\s+/);

    const cmd = command.toLowerCase();
    const reply = text => send(sock, jid, text, m);

    // GROUP COMMANDS
    const groupCommands = [
      "kick", "add", "promote", "demote",
      "tagall", "hidetag", "tagadmin",
      "warn", "unwarn", "mute", "unmute",
      "lock", "unlock", "groupinfo",
      "admins", "members"
    ];

    let metadata;
    let senderAdmin = false;
    let botAdmin = false;

    if (groupCommands.includes(cmd)) {
      if (!isGroup) return reply("❌ Group only command!");

      const result = await isGroupAdmin(sock, jid, sender);
      metadata = result.metadata;
      senderAdmin = result.isAdmin;

      const botId = sock.user?.id;
      const bot = metadata.participants.find(
        p => botId && (
          p.id === botId ||
          p.id === botId.split(":")[0] + "@s.whatsapp.net"
        )
      );

      botAdmin = ["admin", "superadmin"].includes(bot?.admin);

      if (!senderAdmin) {
        return reply("❌ Only group admins can use this command!");
      }
    }

    if (
      ["kick", "add", "promote", "demote", "mute",
       "unmute", "lock", "unlock"].includes(cmd) &&
      !botAdmin
    ) {
      return reply("❌ Bot must be a group admin!");
    }

    // GENERAL
    switch (cmd) {
      case "menu":
        return reply(`
╭━━〔 🤖 ${BOT_NAME} 〕━━╮
┃ .ping
┃ .alive
┃ .weather <city>
┃ .generate <prompt>
┃ .getpp <number>
┃
┃ GROUP COMMANDS
┃ .kick @user
┃ .add <number>
┃ .promote @user
┃ .demote @user
┃ .tagall
┃ .hidetag <message>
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
╰━━━━━━━━━━━━━━━━━━╯

POWERED BY ${DEVELOPER}`);

      case "ping":
        return reply("🏓 Pong!\n" + BOT_NAME + " is online.");

      case "alive":
        return reply("✅ RUBI MD 2.0 is alive!");

      // WEATHER
      case "weather": {
        const city = args.join(" ");
        if (!city) return reply("Usage: .weather Colombo");

        const geoResponse = await fetch(
          "https://geocoding-api.open-meteo.com/v1/search?name=" +
          encodeURIComponent(city) + "&count=1&language=en&format=json"
        );

        const geo = await geoResponse.json();
        if (!geo.results?.length) {
          return reply("❌ City not found!");
        }

        const place = geo.results[0];

        const weatherResponse = await fetch(
          "https://api.open-meteo.com/v1/forecast?" +
          new URLSearchParams({
            latitude: place.latitude,
            longitude: place.longitude,
            current: "temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m",
            timezone: "auto"
          })
        );

        const data = await weatherResponse.json();
        const w = data.current;

        return reply(`
🌤️ WEATHER REPORT

📍 City: ${place.name}
🌡️ Temperature: ${w.temperature_2m}°C
🤒 Feels like: ${w.apparent_temperature}°C
💧 Humidity: ${w.relative_humidity_2m}%
🌧️ Rain: ${w.precipitation} mm
💨 Wind: ${w.wind_speed_10m} km/h
🌥️ Weather code: ${w.weather_code}

🤖 ${BOT_NAME}`);
      }

      // AI IMAGE GENERATION
      case "generate": {
        const prompt = args.join(" ");
        if (!prompt) {
          return reply("Usage: .generate a cute cartoon cat");
        }

        const api = process.env.IMAGE_API_URL;
        const key = process.env.IMAGE_API_KEY;

        if (!api || !key) {
          return reply(
            "❌ Image API not configured.\n" +
            "Set IMAGE_API_URL and IMAGE_API_KEY first."
          );
        }

        const response = await fetch(api, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${key}`
          },
          body: JSON.stringify({ prompt })
        });

        if (!response.ok) {
          return reply("❌ Image API error: " + response.status);
        }

        const result = await response.json();

        let image;
        if (result.image_url) {
          image = { url: result.image_url };
        } else if (result.data?.[0]?.url) {
          image = { url: result.data[0].url };
        } else if (result.data?.[0]?.b64_json) {
          image = Buffer.from(
            result.data[0].b64_json, "base64"
          );
        } else {
          return reply("❌ Invalid image API response.");
        }

        return sock.sendMessage(jid, {
          image,
          caption: `🎨 Generated by ${BOT_NAME}`
        }, { quoted: m });
      }

      // GET PROFILE PICTURE
      case "getpp": {
        const number = digitsOnly(args[0]);
        if (number.length < 7 || number.length > 15) {
          return reply("Usage: .getpp 947XXXXXXXX");
        }

        const jidToCheck = number + "@s.whatsapp.net";
        const [contact] = await sock.onWhatsApp(jidToCheck);

        if (!contact?.exists) {
          return reply("❌ WhatsApp account not found.");
        }

        try {
          const url = await sock.profilePictureUrl(
            contact.jid, "image"
          );

          if (!url) throw new Error("No picture");

          return sock.sendMessage(jid, {
            image: { url },
            caption: "📸 Profile Picture\nRUBI MD 2.0"
          }, { quoted: m });

        } catch {
          return reply(
            "❌ Profile picture unavailable. " +
            "The user may have restricted profile-picture visibility."
          );
        }
      }

      // KICK
      case "kick": {
        const target = getTarget(m, args);
        if (!target) return reply("Tag or reply to a member.");
        await sock.groupParticipantsUpdate(jid, [target], "remove");
        return reply("✅ Member removed.");
      }

      // ADD
      case "add": {
        const target = getTarget(m, args);
        if (!target) return reply("Usage: .add 947XXXXXXXX");
        await sock.groupParticipantsUpdate(jid, [target], "add");
        return reply("✅ Add request processed.");
      }

      // PROMOTE
      case "promote": {
        const target = getTarget(m, args);
        if (!target) return reply("Tag a member.");
        await sock.groupParticipantsUpdate(jid, [target], "promote");
        return reply("👑 Member promoted to admin.");
      }

      // DEMOTE
      case "demote": {
        const target = getTarget(m, args);
        if (!target) return reply("Tag an admin.");
        await sock.groupParticipantsUpdate(jid, [target], "demote");
        return reply("✅ Admin demoted.");
      }

      // TAG ALL
      case "tagall": {
        const members = metadata.participants;
        const mentions = members.map(p => p.id);
        const text = args.join(" ") || "Attention everyone!";

        return sock.sendMessage(jid, {
          text: `📢 ${text}\n\n` +
            mentions.map(u => "@" + getNumber(u)).join(" "),
          mentions
        }, { quoted: m });
      }

      // HIDE TAG
      case "hidetag": {
        const members = metadata.participants;
        const mentions = members.map(p => p.id);

        return sock.sendMessage(jid, {
          text: args.join(" ") || "📢 Attention!",
          mentions
        }, { quoted: m });
      }

      // TAG ADMINS
      case "tagadmin": {
        const admins = metadata.participants.filter(
          p => ["admin", "superadmin"].includes(p.admin)
        );

        const mentions = admins.map(p => p.id);

        return sock.sendMessage(jid, {
          text: "👑 GROUP ADMINS\n" +
            mentions.map(u => "@" + getNumber(u)).join(" "),
          mentions
        }, { quoted: m });
      }

      // WARN
      case "warn": {
        const target = getTarget(m, args);
        if (!target) return reply("Tag a member.");

        const count = (warnings.get(target) || 0) + 1;
        warnings.set(target, count);

        return reply(
          `⚠️ Warning issued!\n` +
          `Member: @${getNumber(target)}\n` +
          `Warnings: ${count}/3`,
        ).then(() => {});
      }

      // UNWARN
      case "unwarn": {
        const target = getTarget(m, args);
        if (!target) return reply("Tag a member.");

        const count = Math.max(
          0, (warnings.get(target) || 0) - 1
        );

        warnings.set(target, count);
        return reply(`✅ Warning removed. Remaining: ${count}`);
      }

      // MUTE GROUP (only admins can send)
      case "mute":
        await sock.groupSettingUpdate(jid, "announcement");
        return reply("🔇 Group muted. Only admins can send messages.");

      case "unmute":
        await sock.groupSettingUpdate(jid, "not_announcement");
        return reply("🔊 Group unmuted.");

      // LOCK SETTINGS
      case "lock":
        await sock.groupSettingUpdate(jid, "locked");
        return reply("🔒 Group settings locked.");

      case "unlock":
        await sock.groupSettingUpdate(jid, "unlocked");
        return reply("🔓 Group settings unlocked.");

      // GROUP INFO
      case "groupinfo":
        return reply(`
📋 GROUP INFORMATION

Name: ${metadata.subject}
Members: ${metadata.participants.length}
Admins: ${metadata.participants.filter(
  p => ["admin", "superadmin"].includes(p.admin)
).length}
Group ID: ${jid}
`);

      // ADMINS
      case "admins": {
        const admins = metadata.participants.filter(
          p => ["admin", "superadmin"].includes(p.admin)
        );

        const mentions = admins.map(p => p.id);
        return sock.sendMessage(jid, {
          text: "👑 GROUP ADMINS\n" +
            mentions.map(u => "@" + getNumber(u)).join("\n"),
          mentions
        }, { quoted: m });
      }

      // MEMBERS
      case "members":
        return reply(
          `👥 Total members: ${metadata.participants.length}`
        );

      default:
        return;
    }

  } catch (error) {
    console.error("RUBI COMMAND ERROR:", error);
    await sock.sendMessage(
      m.key.remoteJid,
      { text: "❌ Command failed. Check bot permissions and logs." },
      { quoted: m }
    );
  }
}
