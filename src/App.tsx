import React, { useState, useEffect, useRef } from "react";
import { motion, AnimatePresence } from "motion/react";
import { 
  Users, 
  Plus, 
  Trash2, 
  Calendar as CalendarIcon, 
  Check, 
  X,
  ChevronLeft,
  ChevronRight,
  Building2,
  ChevronDown,
  ChevronUp,
  Edit2,
  Save
} from "lucide-react";
import { 
  startOfWeek, 
  addDays, 
  format, 
  isSameDay, 
  parseISO, 
  isToday,
  eachDayOfInterval,
  endOfWeek
} from "date-fns";
import { de } from "date-fns/locale";

interface Member {
  id: number;
  name: string;
  team: string;
}

const TEAMS = ["01 GPL", "02 PM", "03 BM", "04 IBM", "05 ACM", "06 DESIGN"];

interface Presence {
  member_id: number;
  date: string;
}

export default function App() {
  const [members, setMembers] = useState<Member[]>([]);
  const [presence, setPresence] = useState<Presence[]>([]);
  const [newName, setNewName] = useState("");
  const [newTeam, setNewTeam] = useState("01 GPL");
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editName, setEditName] = useState("");
  const [editTeam, setEditTeam] = useState("");
  const [collapsedTeams, setCollapsedTeams] = useState<Set<string>>(new Set());
  const [isAdding, setIsAdding] = useState(false);
  const [logoError, setLogoError] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [showConfirm, setShowConfirm] = useState<{ show: boolean; ids: number[]; message: string }>({ show: false, ids: [], message: "" });
  const [isDeleting, setIsDeleting] = useState(false);
  const [currentWeekStart, setCurrentWeekStart] = useState(() => startOfWeek(new Date(), { weekStartsOn: 1 }));
  const socketRef = useRef<WebSocket | null>(null);

  const [sortByDay, setSortByDay] = useState<string | null>(null);

  // Calculate workdays (Mon-Fri) for the current week
  const workdays = [0, 1, 2, 3, 4].map(day => addDays(currentWeekStart, day));

  // Sorted members based on selected day
  const sortedMembers = [...members].sort((a, b) => {
    if (!sortByDay) return 0;
    const aPresent = presence.some(p => p.member_id === a.id && p.date === sortByDay);
    const bPresent = presence.some(p => p.member_id === b.id && p.date === sortByDay);
    if (aPresent && !bPresent) return -1;
    if (!aPresent && bPresent) return 1;
    return a.name.localeCompare(b.name);
  });

  useEffect(() => {
    // Initial data fetch
    fetch("/api/state")
      .then(res => res.json())
      .then(data => {
        setMembers(data.members);
        setPresence(data.presence);
      });

    // WebSocket setup
    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const socket = new WebSocket(`${protocol}//${window.location.host}`);
    socketRef.current = socket;

    socket.onmessage = (event) => {
      const data = JSON.parse(event.data);
      switch (data.type) {
        case "MEMBER_ADDED":
          setMembers(prev => [...prev, data.member]);
          break;
        case "MEMBER_UPDATED":
          setMembers(prev => prev.map(m => m.id === data.member.id ? data.member : m));
          break;
        case "MEMBER_DELETED":
          setMembers(prev => prev.filter(m => m.id !== data.memberId));
          setPresence(prev => prev.filter(p => p.member_id !== data.memberId));
          setSelectedIds(prev => {
            const next = new Set(prev);
            next.delete(data.memberId);
            return next;
          });
          break;
        case "PRESENCE_ADDED":
          setPresence(prev => [...prev, { member_id: data.memberId, date: data.date }]);
          break;
        case "PRESENCE_REMOVED":
          setPresence(prev => prev.filter(p => !(p.member_id === data.memberId && p.date === data.date)));
          break;
      }
    };

    return () => socket.close();
  }, []);

  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;

    try {
      const res = await fetch("/api/members", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newName, team: newTeam }),
      });
      if (res.ok) {
        setNewName("");
        setNewTeam("01 GPL");
        setIsAdding(false);
      }
    } catch (err) {
      console.error("Failed to add member", err);
    }
  };

  const handleUpdateMember = async (id: number) => {
    if (!editName.trim()) return;
    try {
      const res = await fetch(`/api/members/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: editName, team: editTeam }),
      });
      if (res.ok) {
        setEditingId(null);
      }
    } catch (err) {
      console.error("Failed to update member", err);
    }
  };

  const startEditing = (member: Member) => {
    setEditingId(member.id);
    setEditName(member.name);
    setEditTeam(member.team);
  };

  const toggleTeamCollapse = (team: string) => {
    setCollapsedTeams(prev => {
      const next = new Set(prev);
      if (next.has(team)) next.delete(team);
      else next.add(team);
      return next;
    });
  };

  const togglePresence = (memberId: number, date: Date) => {
    const dateStr = format(date, "yyyy-MM-dd");
    socketRef.current?.send(JSON.stringify({
      type: "TOGGLE_PRESENCE",
      memberId,
      date: dateStr
    }));
  };

  const toggleSelection = (id: number) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const confirmDelete = (ids: number[], message: string) => {
    setShowConfirm({ show: true, ids, message });
  };

  const executeDelete = async () => {
    setIsDeleting(true);
    try {
      const res = await fetch("/api/members/bulk-delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ memberIds: showConfirm.ids }),
      });
      
      if (res.ok) {
        setSelectedIds(prev => {
          const next = new Set(prev);
          showConfirm.ids.forEach(id => next.delete(id));
          return next;
        });
        setShowConfirm({ show: false, ids: [], message: "" });
      } else {
        const error = await res.json();
        alert(`Fehler beim Löschen: ${error.error || "Unbekannter Fehler"}`);
      }
    } catch (err) {
      console.error("Failed to delete", err);
      alert("Verbindung zum Server fehlgeschlagen.");
    } finally {
      setIsDeleting(false);
    }
  };

  const toggleAll = () => {
    if (selectedIds.size === members.length && members.length > 0) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(members.map(m => m.id)));
    }
  };

  const isPresent = (memberId: number, date: Date) => {
    const dateStr = format(date, "yyyy-MM-dd");
    return presence.some(p => p.member_id === memberId && p.date === dateStr);
  };

  const getDayCount = (date: Date) => {
    const dateStr = format(date, "yyyy-MM-dd");
    return presence.filter(p => p.date === dateStr).length;
  };

  const changeWeek = (weeks: number) => {
    setCurrentWeekStart(prev => addDays(prev, weeks * 7));
    setSortByDay(null);
  };

  const toggleSort = (date: Date) => {
    const dateStr = format(date, "yyyy-MM-dd");
    setSortByDay(prev => prev === dateStr ? null : dateStr);
  };

  return (
    <div className="min-h-screen bg-[#F8F9FA] text-[#1A1A1A] font-sans p-4 md:p-8">
      <AnimatePresence>
        {showConfirm.show && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm">
            <motion.div 
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="bg-white rounded-3xl shadow-2xl p-8 max-w-md w-full border border-gray-100"
            >
              <div className="flex items-center gap-4 mb-6 text-red-600">
                <div className="p-3 bg-red-50 rounded-2xl">
                  <Trash2 size={24} />
                </div>
                <h3 className="text-xl font-bold">Löschen bestätigen</h3>
              </div>
              <p className="text-gray-600 mb-8 leading-relaxed">
                {showConfirm.message}
              </p>
              <div className="flex gap-3">
                <button 
                  disabled={isDeleting}
                  onClick={() => setShowConfirm({ show: false, ids: [], message: "" })}
                  className="flex-1 py-3 px-4 rounded-xl font-bold text-gray-500 hover:bg-gray-50 transition-colors disabled:opacity-50"
                >
                  Abbrechen
                </button>
                <button 
                  disabled={isDeleting}
                  onClick={executeDelete}
                  className="flex-1 py-3 px-4 rounded-xl font-bold bg-red-600 text-white hover:bg-red-700 transition-all shadow-lg shadow-red-100 disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  {isDeleting ? (
                    <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  ) : (
                    "Endgültig löschen"
                  )}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <div className="max-w-6xl mx-auto">
        {/* Header */}
        <header className="mb-8 flex flex-col md:flex-row md:items-start justify-between gap-6">
          <div className="flex-1">
            <div className="flex items-center gap-3 mb-2">
              <div className="p-2 bg-emerald-100 text-emerald-700 rounded-lg">
                <Building2 size={24} />
              </div>
              <h1 className="text-3xl font-bold tracking-tight">Projektbüro Planer</h1>
            </div>
            <p className="text-gray-500 font-medium">Wer ist diese Woche im Projektbüro Büchel?</p>
          </div>

          <div className="flex flex-col items-end gap-4">
            <div className="h-12 flex items-center">
              <img 
                src="https://raw.githubusercontent.com/chriszenker/f35anwesenheit/refs/heads/main/web_DreesSommer_F8F9FA.svg" 
                alt="Drees & Sommer Logo" 
                className="h-full object-contain"
                referrerPolicy="no-referrer"
              />
            </div>
            <div className="flex items-center gap-4 bg-white p-2 rounded-2xl shadow-sm border border-gray-100">
              <button 
                onClick={() => changeWeek(-1)}
                className="p-2 hover:bg-gray-50 rounded-xl transition-colors text-gray-400 hover:text-gray-900"
              >
                <ChevronLeft size={20} />
              </button>
              <div className="flex items-center gap-2 px-2 min-w-[200px] justify-center">
                <CalendarIcon size={18} className="text-emerald-600" />
                <span className="font-semibold">
                  KW {format(currentWeekStart, "w")} ({format(currentWeekStart, "dd.MM.")} - {format(addDays(currentWeekStart, 4), "dd.MM.yyyy")})
                </span>
              </div>
              <button 
                onClick={() => changeWeek(1)}
                className="p-2 hover:bg-gray-50 rounded-xl transition-colors text-gray-400 hover:text-gray-900"
              >
                <ChevronRight size={20} />
              </button>
            </div>
          </div>
        </header>

        {/* Main Grid */}
        <div className="bg-white rounded-[2rem] shadow-xl shadow-gray-200/50 border border-gray-100 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse">
              <thead>
                <tr className="border-bottom border-gray-100">
                  <th className="p-4 text-left bg-gray-50/50 w-48">
                    <div className="flex items-center gap-3">
                      <input 
                        type="checkbox"
                        checked={selectedIds.size === members.length && members.length > 0}
                        onChange={toggleAll}
                        className="w-4 h-4 rounded border-gray-300 text-red-600 focus:ring-red-500 cursor-pointer"
                        title="Alle auswählen"
                      />
                      <div className="flex items-center gap-2 text-gray-400 uppercase text-[10px] font-bold tracking-widest">
                        <Users size={14} />
                        Teammitglieder
                      </div>
                    </div>
                  </th>
                  {workdays.map((day) => {
                    const dateStr = format(day, "yyyy-MM-dd");
                    const isSorted = sortByDay === dateStr;
                    const count = getDayCount(day);
                    return (
                      <th 
                        key={day.toString()} 
                        onClick={() => toggleSort(day)}
                        className={`p-4 text-center min-w-[100px] cursor-pointer transition-colors hover:bg-gray-100/50 ${isToday(day) ? 'bg-gray-200/40' : ''} ${isSorted ? 'bg-blue-50/50' : ''}`}
                      >
                        <div className="flex flex-col items-center gap-2">
                          <span className="text-[10px] font-bold uppercase tracking-widest text-gray-400">
                            {format(day, "EEEE", { locale: de })}
                          </span>
                          <span className={`text-lg font-bold ${isToday(day) ? 'text-[#10b981]' : 'text-gray-900'}`}>
                            {format(day, "dd.MM.")}
                          </span>
                          <div className={`
                            w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold transition-all
                            ${count > 0 ? 'bg-[#575756] text-white shadow-sm' : 'bg-gray-100 text-gray-400'}
                          `}>
                            {count}
                          </div>
                        </div>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {(Array.from(new Set(members.map(m => m.team))) as string[]).sort().map(team => {
                  const teamMembers = sortedMembers.filter(m => m.team === team);
                  const isCollapsed = collapsedTeams.has(team);
                  
                  return (
                    <React.Fragment key={team}>
                      {/* Group Header */}
                      <tr 
                        onClick={() => toggleTeamCollapse(team)}
                        className="bg-[#b2b2b2] cursor-pointer hover:bg-[#a0a0a0] transition-colors border-t border-gray-100"
                      >
                        <td colSpan={workdays.length + 1} className="px-4 py-2">
                          <div className="flex items-center gap-2">
                            {isCollapsed ? <ChevronRight size={14} className="text-gray-800" /> : <ChevronDown size={14} className="text-gray-800" />}
                            <span className="text-[11px] font-bold uppercase tracking-wider text-gray-800">
                              {team} ({teamMembers.length})
                            </span>
                          </div>
                        </td>
                      </tr>
                      
                      {!isCollapsed && (
                        <AnimatePresence mode="popLayout">
                          {teamMembers.map((member) => (
                            <motion.tr 
                              layout
                              initial={{ opacity: 0, y: 10 }}
                              animate={{ opacity: 1, y: 0 }}
                              exit={{ opacity: 0, scale: 0.95 }}
                              key={member.id} 
                              className={`group border-t border-gray-50 hover:bg-gray-50/50 transition-colors ${selectedIds.has(member.id) ? 'bg-red-50/30' : ''}`}
                            >
                              <td className="px-4 py-2 font-semibold text-gray-700 flex items-center gap-3 h-14">
                                <input 
                                  type="checkbox"
                                  checked={selectedIds.has(member.id)}
                                  onChange={() => toggleSelection(member.id)}
                                  className="w-4 h-4 rounded border-gray-300 text-red-600 focus:ring-red-500 cursor-pointer"
                                />
                                <div className="flex-1 flex items-center justify-between min-w-0 gap-2">
                                  {editingId === member.id ? (
                                    <div className="flex items-center gap-2 flex-1">
                                      <input
                                        autoFocus
                                        type="text"
                                        value={editName}
                                        onChange={(e) => setEditName(e.target.value)}
                                        className="flex-1 bg-white border border-gray-200 rounded px-2 py-1 text-sm focus:ring-1 focus:ring-emerald-500 outline-none"
                                      />
                                      <select
                                        value={editTeam}
                                        onChange={(e) => setEditTeam(e.target.value)}
                                        className="bg-white border border-gray-200 rounded px-1 py-1 text-xs focus:ring-1 focus:ring-emerald-500 outline-none"
                                      >
                                        {TEAMS.map(t => <option key={t} value={t}>{t}</option>)}
                                      </select>
                                      <button 
                                        onClick={() => handleUpdateMember(member.id)}
                                        className="text-emerald-600 hover:text-emerald-700 p-1"
                                      >
                                        <Save size={16} />
                                      </button>
                                      <button 
                                        onClick={() => setEditingId(null)}
                                        className="text-gray-400 hover:text-gray-600 p-1"
                                      >
                                        <X size={16} />
                                      </button>
                                    </div>
                                  ) : (
                                    <>
                                      <div 
                                        className="flex flex-col min-w-0 cursor-pointer hover:text-emerald-600 transition-colors"
                                        onClick={() => startEditing(member)}
                                      >
                                        <span className="truncate text-sm">{member.name}</span>
                                        <span className="text-[10px] text-gray-400 font-normal">{member.team}</span>
                                      </div>
                                      <div className="flex items-center gap-1">
                                        <button 
                                          onClick={() => startEditing(member)}
                                          className="opacity-0 group-hover:opacity-100 p-1.5 text-gray-400 hover:text-emerald-600 transition-all rounded-lg hover:bg-emerald-50"
                                          title="Bearbeiten"
                                        >
                                          <Edit2 size={14} />
                                        </button>
                                        <button 
                                          onClick={() => confirmDelete([member.id], `Möchten Sie ${member.name} wirklich aus der Liste entfernen?`)}
                                          className="opacity-0 group-hover:opacity-100 p-1.5 text-gray-400 hover:text-red-500 transition-all rounded-lg hover:bg-red-50"
                                          title="Löschen"
                                        >
                                          <Trash2 size={14} />
                                        </button>
                                      </div>
                                    </>
                                  )}
                                </div>
                              </td>
                              {workdays.map((day) => {
                                const active = isPresent(member.id, day);
                                return (
                                  <td key={day.toString()} className={`p-1 px-2 ${isToday(day) ? 'bg-gray-200/20' : ''}`}>
                                    <button
                                      onClick={() => togglePresence(member.id, day)}
                                      className={`
                                        w-full h-10 rounded-xl transition-all duration-300 flex items-center justify-center
                                        ${active 
                                          ? 'bg-emerald-500 text-white shadow-md shadow-emerald-100 scale-[0.98]' 
                                          : 'bg-gray-50 text-transparent hover:bg-gray-100 hover:text-gray-300'
                                        }
                                      `}
                                    >
                                      <Check size={18} strokeWidth={3} className={active ? 'scale-100' : 'scale-75'} />
                                    </button>
                                  </td>
                                );
                              })}
                            </motion.tr>
                          ))}
                        </AnimatePresence>
                      )}
                    </React.Fragment>
                  );
                })}

                {/* Add Member Row */}
                <tr>
                  <td colSpan={workdays.length + 1} className="p-3">
                    <div className="flex flex-col md:flex-row gap-3">
                      <div className="flex-1">
                        {isAdding ? (
                          <motion.form 
                            initial={{ opacity: 0, y: -10 }}
                            animate={{ opacity: 1, y: 0 }}
                            onSubmit={handleAddMember}
                            className="flex items-center gap-3 bg-gray-50 p-2 rounded-xl border border-dashed border-gray-200"
                          >
                            <input
                              autoFocus
                              type="text"
                              value={newName}
                              onChange={(e) => setNewName(e.target.value)}
                              placeholder="Name..."
                              className="flex-1 bg-transparent border-none focus:ring-0 font-semibold px-2 text-sm"
                            />
                            <select
                              value={newTeam}
                              onChange={(e) => setNewTeam(e.target.value)}
                              className="bg-white border border-gray-200 rounded px-2 py-1 text-xs focus:ring-1 focus:ring-emerald-500 outline-none"
                            >
                              {TEAMS.map(t => <option key={t} value={t}>{t}</option>)}
                            </select>
                            <button 
                              type="button"
                              onClick={() => setIsAdding(false)}
                              className="p-1 text-gray-400 hover:text-gray-600"
                            >
                              <X size={18} />
                            </button>
                            <button 
                              type="submit"
                              className="bg-emerald-600 text-white px-3 py-1.5 rounded-lg font-bold text-xs hover:bg-emerald-700 transition-colors"
                            >
                              Hinzufügen
                            </button>
                          </motion.form>
                        ) : (
                          <button 
                            onClick={() => setIsAdding(true)}
                            className="w-full py-2 border-2 border-dashed border-gray-100 rounded-xl text-gray-400 hover:border-emerald-200 hover:text-emerald-600 hover:bg-emerald-50/30 transition-all flex items-center justify-center gap-2 font-bold text-xs"
                          >
                            <Plus size={16} />
                            Mitarbeiter hinzufügen
                          </button>
                        )}
                      </div>
                      
                      {selectedIds.size > 0 && (
                        <motion.button
                          initial={{ opacity: 0, scale: 0.9 }}
                          animate={{ opacity: 1, scale: 1 }}
                          onClick={() => confirmDelete(Array.from(selectedIds), `Möchten Sie die ${selectedIds.size} ausgewählten Mitarbeiter wirklich löschen?`)}
                          className="bg-red-500 text-white px-6 py-2 rounded-xl font-bold text-xs hover:bg-red-600 transition-all shadow-lg shadow-red-100 flex items-center justify-center gap-2"
                        >
                          <Trash2 size={16} />
                          {selectedIds.size} Mitarbeiter löschen
                        </motion.button>
                      )}

                      {members.length > 0 && selectedIds.size === 0 && (
                        <button
                          onClick={() => confirmDelete(members.map(m => m.id), "Möchten Sie wirklich ALLE Mitarbeiter und deren Anwesenheiten aus der Liste entfernen? Diese Aktion kann nicht rückgängig gemacht werden.")}
                          className="text-gray-400 hover:text-red-500 transition-colors font-bold text-[10px] uppercase tracking-widest px-4"
                        >
                          Alle löschen
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        {/* Footer Stats */}
        <footer className="mt-8 grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="bg-white p-6 rounded-3xl border border-gray-100 shadow-sm">
            <p className="text-gray-400 text-xs font-bold uppercase tracking-widest mb-1">Team Größe</p>
            <p className="text-3xl font-bold text-gray-900">{members.length}</p>
          </div>
          <div className="bg-white p-6 rounded-3xl border border-gray-100 shadow-sm">
            <p className="text-gray-400 text-xs font-bold uppercase tracking-widest mb-1">Büro-Besuche heute</p>
            <p className="text-3xl font-bold text-emerald-600">
              {members.filter(m => isPresent(m.id, new Date())).length}
            </p>
          </div>
          <div className="bg-white p-6 rounded-3xl border border-gray-100 shadow-sm">
            <p className="text-gray-400 text-xs font-bold uppercase tracking-widest mb-1">Aktivität KW {format(currentWeekStart, "w")}</p>
            <p className="text-3xl font-bold text-gray-900">
              {presence.filter(p => workdays.some(d => format(d, "yyyy-MM-dd") === p.date)).length}
            </p>
          </div>
        </footer>
      </div>
    </div>
  );
}
