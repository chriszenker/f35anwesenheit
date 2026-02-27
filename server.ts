import express from "express";
import { createServer } from "http";
import { WebSocketServer, WebSocket } from "ws";
import { createServer as createViteServer } from "vite";
import Database from "better-sqlite3";
import { startOfWeek, addDays, format, isSameDay, parseISO } from "date-fns";
import { de } from "date-fns/locale";

const app = express();
const server = createServer(app);
const wss = new WebSocketServer({ server });
const db = new Database("presence.db");
db.pragma('foreign_keys = ON');

// Initialize Database
db.exec(`
  CREATE TABLE IF NOT EXISTS members (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    team TEXT NOT NULL DEFAULT '01 GPL'
  );
  CREATE TABLE IF NOT EXISTS presence (
    member_id INTEGER,
    date TEXT,
    PRIMARY KEY (member_id, date),
    FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE
  );
`);

// Wipe all data as requested
db.prepare("DELETE FROM presence").run();
db.prepare("DELETE FROM members").run();

// Migration: Add team column if it doesn't exist
try {
  db.prepare("ALTER TABLE members ADD COLUMN team TEXT NOT NULL DEFAULT '01 GPL'").run();
} catch (e) {
  // Column already exists
}

app.use(express.json());

// API Routes
app.get("/api/state", (req, res) => {
  const members = db.prepare("SELECT * FROM members").all();
  const presence = db.prepare("SELECT * FROM presence").all();
  res.json({ members, presence });
});

app.post("/api/members", (req, res) => {
  const { name, team } = req.body;
  try {
    const info = db.prepare("INSERT INTO members (name, team) VALUES (?, ?)").run(name, team || 'Allgemein');
    const newMember = { id: Number(info.lastInsertRowid), name, team: team || 'Allgemein' };
    console.log("Member added:", newMember);
    broadcast({ type: "MEMBER_ADDED", member: newMember });
    res.json(newMember);
  } catch (e) {
    res.status(400).json({ error: "Fehler beim Hinzufügen des Mitglieds" });
  }
});

app.patch("/api/members/:id", (req, res) => {
  const { name, team } = req.body;
  const { id } = req.params;
  try {
    if (name !== undefined && team !== undefined) {
      db.prepare("UPDATE members SET name = ?, team = ? WHERE id = ?").run(name, team, id);
    } else if (name !== undefined) {
      db.prepare("UPDATE members SET name = ? WHERE id = ?").run(name, id);
    } else if (team !== undefined) {
      db.prepare("UPDATE members SET team = ? WHERE id = ?").run(team, id);
    }
    
    const updatedMember = db.prepare("SELECT * FROM members WHERE id = ?").get(id);
    broadcast({ type: "MEMBER_UPDATED", member: updatedMember });
    res.json(updatedMember);
  } catch (e) {
    res.status(400).json({ error: "Fehler beim Aktualisieren des Mitglieds" });
  }
});

// REST API for deletion (more reliable than WS for actions)
app.delete("/api/members/:id", (req, res) => {
  const mId = Number(req.params.id);
  console.log("REST: Attempting to delete member with ID:", mId);
  try {
    db.transaction(() => {
      db.prepare("DELETE FROM presence WHERE member_id = ?").run(mId);
      db.prepare("DELETE FROM members WHERE id = ?").run(mId);
    })();
    broadcast({ type: "MEMBER_DELETED", memberId: mId });
    res.json({ success: true });
  } catch (e) {
    console.error("REST Delete Error:", e);
    res.status(500).json({ error: "Failed to delete member" });
  }
});

app.post("/api/members/bulk-delete", (req, res) => {
  const { memberIds } = req.body;
  console.log("REST: Attempting bulk delete for IDs:", memberIds);
  try {
    db.transaction(() => {
      const deletePresence = db.prepare("DELETE FROM presence WHERE member_id = ?");
      const deleteMember = db.prepare("DELETE FROM members WHERE id = ?");
      for (const id of memberIds) {
        const mId = Number(id);
        deletePresence.run(mId);
        deleteMember.run(mId);
      }
    })();
    for (const id of memberIds) {
      broadcast({ type: "MEMBER_DELETED", memberId: Number(id) });
    }
    res.json({ success: true });
  } catch (e) {
    console.error("REST Bulk Delete Error:", e);
    res.status(500).json({ error: "Failed to bulk delete members" });
  }
});

// WebSocket Handling
const clients = new Set<WebSocket>();

wss.on("connection", (ws) => {
  clients.add(ws);
  ws.on("close", () => clients.delete(ws));
  
  ws.on("message", (data) => {
    try {
      const message = JSON.parse(data.toString());
      console.log("Received WS message:", message);

      if (message.type === "TOGGLE_PRESENCE") {
        const { memberId, date } = message;
        const mId = Number(memberId);
        const existing = db.prepare("SELECT * FROM presence WHERE member_id = ? AND date = ?").get(mId, date);
        
        if (existing) {
          db.prepare("DELETE FROM presence WHERE member_id = ? AND date = ?").run(mId, date);
          broadcast({ type: "PRESENCE_REMOVED", memberId: mId, date });
        } else {
          db.prepare("INSERT INTO presence (member_id, date) VALUES (?, ?)").run(mId, date);
          broadcast({ type: "PRESENCE_ADDED", memberId: mId, date });
        }
      }
    } catch (e) {
      console.error("WS Message Error:", e);
    }
  });
});

function broadcast(data: any) {
  const payload = JSON.stringify(data);
  clients.forEach((client) => {
    if (client.readyState === WebSocket.OPEN) {
      client.send(payload);
    }
  });
}

// Vite Integration
async function setupVite() {
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static("dist"));
  }

  const PORT = 3000;
  server.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

setupVite();
