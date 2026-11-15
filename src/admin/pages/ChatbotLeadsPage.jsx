'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Search, Send, RefreshCw, MessageCircle, Mail, Phone, Circle, UserRound, CheckCheck, Bell, X, Volume2, VolumeX, ArrowLeft } from 'lucide-react';
import { fetchChatbotLeads, replyToChatbotLead } from '../services/api';
import { formatDate } from '../utils/date';
import { playNotificationSound, primeNotificationSound } from '@/lib/notificationSound';

const getLeadRows = (value, depth = 0) => {
  if (Array.isArray(value)) return value;
  if (!value || typeof value !== 'object' || depth > 4) return null;
  for (const key of ['leads', 'chatbotLeads', 'items', 'results', 'records', 'docs', 'queries', 'data']) {
    const rows = getLeadRows(value[key], depth + 1);
    if (rows) return rows;
  }
  return null;
};

const initials = (name = '') => name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase() || 'C';
const leadId = (lead) => lead?._id || lead?.id;
const customerTurn = (lead) => {
  const history = lead?.messages || lead?.history || lead?.conversationHistory || lead?.conversation || [];
  const latest = Array.isArray(history) ? [...history].reverse().find((message) => ['user', 'customer', 'visitor'].includes(String(message.role || message.sender || message.author || '').toLowerCase())) : null;
  const text = latest?.text || latest?.message || latest?.content || latest?.question || lead?.question || '';
  const timestamp = latest?.createdAt || latest?.timestamp || lead?.createdAt || '';
  return { text, signature: String(latest?._id || latest?.id || `${timestamp}:${text}`) };
};

export default function ChatbotLeadsPage() {
  const [leads, setLeads] = useState([]);
  const [selectedId, setSelectedId] = useState('');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [incomingQuery, setIncomingQuery] = useState(null);
  const [mobileView, setMobileView] = useState('list');
  const [soundEnabled, setSoundEnabled] = useState(() => typeof window === 'undefined' || window.localStorage.getItem('extell-admin-chat-sound') !== 'off');
  const knownLeadIds = useRef(new Set());
  const leadBaselineReady = useRef(false);

  const loadLeads = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    try {
      const params = { page: 1, limit: 200 };
      if (filter !== 'all') params.status = filter;
      if (query.trim()) params.q = query.trim();
      const response = await fetchChatbotLeads(params);
      if (response?.success === false) throw new Error(response?.message || 'Unable to load conversations.');
      const rows = getLeadRows(response) || [];
      setLeads(rows);
      setSelectedId((current) => current && rows.some((row) => String(leadId(row)) === current) ? current : String(leadId(rows[0]) || ''));
      setError('');
    } catch (loadError) {
      setError(loadError?.response?.data?.message || loadError?.message || 'Unable to load conversations.');
    } finally {
      if (!quiet) setLoading(false);
    }
  }, [filter, query]);

  useEffect(() => {
    loadLeads();
    const timer = window.setInterval(() => loadLeads(true), 30000);
    return () => window.clearInterval(timer);
  }, [loadLeads]);

  useEffect(() => {
    let active = true;
    const checkForNewQueries = async () => {
      try {
        const response = await fetchChatbotLeads({ page: 1, limit: 100 });
        if (!active) return;
        const rows = getLeadRows(response) || [];
        if (!leadBaselineReady.current) {
          rows.forEach((row) => {
            if (leadId(row)) knownLeadIds.current.add(`${leadId(row)}:${customerTurn(row).signature}`);
          });
          leadBaselineReady.current = true;
          return;
        }
        const arrivals = rows.filter((row) => {
          if (!leadId(row)) return false;
          const signature = `${leadId(row)}:${customerTurn(row).signature}`;
          return !knownLeadIds.current.has(signature);
        });
        rows.forEach((row) => {
          if (leadId(row)) knownLeadIds.current.add(`${leadId(row)}:${customerTurn(row).signature}`);
        });
        if (arrivals.length) {
          const newest = arrivals[0];
          setIncomingQuery({ ...newest, question: customerTurn(newest).text || newest.question });
          if (soundEnabled) playNotificationSound();
          loadLeads(true);
        }
      } catch (pollError) {
        console.error('Unable to check for new chatbot queries:', pollError);
      }
    };
    checkForNewQueries();
    const timer = window.setInterval(checkForNewQueries, 5000);
    return () => { active = false; window.clearInterval(timer); };
  }, [loadLeads, soundEnabled]);

  const filtered = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    return leads.filter((lead) => {
      const status = lead.status || 'open';
      if (filter === 'open' && !['open', 'new', 'pending'].includes(status.toLowerCase())) return false;
      if (filter === 'replied' && !['replied', 'resolved', 'closed'].includes(status.toLowerCase())) return false;
      return !normalized || [lead.fullName, lead.name, lead.email, lead.question, lead.answer].some((value) => String(value || '').toLowerCase().includes(normalized));
    });
  }, [leads, query, filter]);

  const selected = leads.find((lead) => String(leadId(lead)) === selectedId) || filtered[0] || null;

  const sendReply = async (event) => {
    event.preventDefault();
    if (!selected || !draft.trim() || sending) return;
    const id = leadId(selected);
    if (!id) {
      setError('This record has no ID, so the backend cannot attach a reply to it.');
      return;
    }
    setSending(true);
    setError('');
    setNotice('');
    try {
      const response = await replyToChatbotLead(id, draft.trim());
      setDraft('');
      const delivery = response?.emailDelivery || response?.emailDeliveryStatus || response?.deliveryStatus;
      setNotice(delivery === 'failed'
        ? `Reply saved, but email delivery failed for ${selected.fullName || selected.name || 'the customer'}.`
        : `Reply sent to ${selected.fullName || selected.name || 'the customer'}.`);
      await loadLeads(true);
    } catch (sendError) {
      setError(sendError?.response?.data?.message || sendError?.message || 'Reply could not be sent.');
    } finally {
      setSending(false);
    }
  };

  const openCount = leads.filter((lead) => ['open', 'new', 'pending'].includes(String(lead.status || 'open').toLowerCase())).length;
  const rawThreadMessages = selected ? (selected.messages || selected.history || selected.conversationHistory || selected.conversation || []) : [];
  const threadMessages = Array.isArray(rawThreadMessages) ? rawThreadMessages : [];
  const visibleThreadMessages = threadMessages.filter((item) => !['assistant', 'bot', 'ai', 'automated', 'chatbot', 'system', 'sales_assistant', 'sales assistant'].includes(String(item.role || item.sender || item.author || '').toLowerCase()));
  const savedReplies = (selected?.replies || []).filter((reply) => {
    const text = reply.message || reply.text;
    return text && !threadMessages.some((message) => (message.text || message.message || message.content) === text);
  });

  return (
    <div className="space-y-5" onClickCapture={() => { if (soundEnabled) primeNotificationSound(); }}>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div><p className="text-xs font-semibold uppercase tracking-[.2em] text-red-600">Customer care</p><h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-950">Chat inbox</h1><p className="mt-1 text-sm text-slate-500">Website chatbot questions, ready for your team to follow up.</p></div>
        <div className="flex items-center gap-2"><button type="button" onClick={() => { const next = !soundEnabled; setSoundEnabled(next); window.localStorage.setItem('extell-admin-chat-sound', next ? 'on' : 'off'); if (next) primeNotificationSound(); }} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-semibold text-slate-700 shadow-sm hover:bg-slate-50" aria-pressed={soundEnabled} title={soundEnabled ? 'Turn notification sound off' : 'Turn notification sound on'}>{soundEnabled ? <Volume2 size={16} /> : <VolumeX size={16} />}<span className="hidden sm:inline">Sound {soundEnabled ? 'on' : 'off'}</span></button><button onClick={() => loadLeads()} disabled={loading} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 shadow-sm hover:bg-slate-50 disabled:opacity-50"><RefreshCw size={15} className={loading ? 'animate-spin' : ''} /> Refresh</button></div>
      </div>

      {error ? <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</div> : null}
      {notice ? <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{notice}</div> : null}
      {incomingQuery ? <div role="status" className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 shadow-sm"><Bell size={18} className="mt-0.5 shrink-0 text-amber-700" /><div className="min-w-0 flex-1"><p className="text-sm font-semibold text-amber-950">New customer query</p><p className="mt-1 text-sm text-amber-900"><strong>{incomingQuery.fullName || incomingQuery.name || 'Website visitor'}</strong>: {incomingQuery.question || 'Sent a new message.'}</p><button type="button" onClick={() => { setFilter('all'); setQuery(''); setSelectedId(String(leadId(incomingQuery))); setIncomingQuery(null); }} className="mt-2 text-xs font-bold text-amber-900 underline">Open conversation</button></div><button type="button" aria-label="Dismiss new query notification" onClick={() => setIncomingQuery(null)} className="rounded-md p-1 text-amber-700 hover:bg-amber-100"><X size={16} /></button></div> : null}

      <section className={`chat-inbox-layout grid h-[calc(100dvh-18rem)] min-h-[360px] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm lg:h-[calc(100dvh-14.5rem)] lg:min-h-[400px] lg:grid-cols-[330px_minmax(0,1fr)]`}>
        <aside className={`chat-inbox-list ${mobileView === 'thread' ? 'hidden' : 'flex'} min-h-0 flex-col border-b border-slate-200 lg:flex lg:border-b-0 lg:border-r`}>
          <div className="border-b border-slate-100 p-4">
            <div className="flex items-center justify-between"><div><h2 className="font-semibold text-slate-900">Conversations</h2><p className="mt-0.5 text-xs text-slate-500">{openCount} awaiting follow-up</p></div><span className="rounded-full bg-red-50 px-2.5 py-1 text-xs font-bold text-red-700">{leads.length}</span></div>
            <label className="mt-4 flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5"><Search size={16} className="shrink-0 text-slate-400" /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search name or question" className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-slate-400" /></label>
            <div className="mt-3 flex gap-1 rounded-lg bg-slate-100 p-1">{[['all', 'All'], ['open', 'Open'], ['replied', 'Replied']].map(([key, label]) => <button key={key} onClick={() => setFilter(key)} className={`flex-1 rounded-md px-2 py-1.5 text-xs font-semibold ${filter === key ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}>{label}</button>)}</div>
          </div>
          <div className="flex-1 overflow-y-auto">
            {loading && leads.length === 0 ? <p className="p-6 text-center text-sm text-slate-400">Loading conversations…</p> : null}
            {!loading && filtered.length === 0 ? <div className="px-6 py-12 text-center"><MessageCircle size={24} className="mx-auto text-slate-300" /><p className="mt-3 text-sm font-medium text-slate-700">No conversations found</p><p className="mt-1 text-xs text-slate-400">Try another search or filter.</p></div> : null}
            {filtered.map((lead, index) => {
              const id = String(leadId(lead) || `${lead.email}-${lead.createdAt}-${index}`);
              const active = id === selectedId;
              const status = String(lead.status || 'open').toLowerCase();
              const replied = ['replied', 'resolved', 'closed'].includes(status);
              return <button key={id} onClick={() => { setSelectedId(id); setDraft(''); setNotice(''); setMobileView('thread'); }} className={`w-full border-b border-slate-100 p-4 text-left transition hover:bg-slate-50 ${active ? 'bg-red-50/70 ring-1 ring-inset ring-red-100' : ''}`}>
                <div className="flex gap-3"><span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-sm font-bold ${active ? 'bg-red-600 text-white' : 'bg-slate-100 text-slate-600'}`}>{initials(lead.fullName || lead.name)}</span><span className="min-w-0 flex-1"><span className="flex items-center justify-between gap-2"><span className="truncate text-sm font-semibold text-slate-900">{lead.fullName || lead.name || 'Website visitor'}</span><span className="shrink-0 text-[10px] text-slate-400">{formatDate(lead.createdAt)}</span></span><span className="mt-0.5 block truncate text-xs text-slate-500">{lead.email || 'No email provided'}</span><span className="mt-2 block line-clamp-2 text-xs leading-relaxed text-slate-600">{lead.question || 'No question text'}</span><span className={`mt-2 inline-flex items-center gap-1 text-[10px] font-semibold ${replied ? 'text-emerald-700' : 'text-amber-700'}`}><Circle size={7} fill="currentColor" />{replied ? 'Replied' : 'Needs reply'}</span></span></div>
              </button>;
            })}
          </div>
        </aside>

        <div className={`chat-inbox-thread ${mobileView === 'list' ? 'hidden' : 'flex'} min-h-0 min-w-0 flex-col bg-[#f7f8fa] lg:flex`}>
          {selected ? <>
            <header className="flex items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 py-3 sm:px-5 sm:py-4"><div className="flex min-w-0 items-center gap-2 sm:gap-3"><button type="button" onClick={() => setMobileView('list')} aria-label="Back to conversations" className="chat-inbox-back rounded-lg p-2 text-slate-500 hover:bg-slate-100 lg:hidden"><ArrowLeft size={19} /></button><span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-red-100 text-sm font-bold text-red-700 sm:h-11 sm:w-11">{initials(selected.fullName || selected.name)}</span><div className="min-w-0"><h2 className="truncate text-sm font-semibold text-slate-900 sm:text-base">{selected.fullName || selected.name || 'Website visitor'}</h2><p className="truncate text-[11px] text-slate-500 sm:text-xs">{selected.email || 'No email'}{selected.createdAt ? ` · ${formatDate(selected.createdAt)}` : ''}</p></div></div><div className="flex shrink-0 items-center gap-1.5">{selected.email ? <a title="Email customer" href={`mailto:${selected.email}`} className="rounded-lg border border-slate-200 p-2 text-slate-500 hover:bg-slate-50 hover:text-red-700"><Mail size={16} /></a> : null}{selected.phone ? <a title="Call customer" href={`tel:${selected.phone}`} className="rounded-lg border border-slate-200 p-2 text-slate-500 hover:bg-slate-50 hover:text-red-700"><Phone size={16} /></a> : null}<span className="hidden rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 sm:inline-flex"><Circle size={7} className="mr-1.5" fill="currentColor" />Website lead</span></div></header>
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-3 sm:space-y-5 sm:p-6 lg:p-8">
              <div className="mx-auto max-w-xl text-center"><span className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-[11px] font-medium text-slate-500 shadow-sm"><MessageCircle size={13} /> Website chatbot conversation · {formatDate(selected.createdAt)}</span></div>
              {visibleThreadMessages.length ? visibleThreadMessages.map((item, index) => {
                const text = item.text || item.message || item.content || item.question || item.answer || '';
                if (!text) return null;
                const role = String(item.role || item.sender || item.author || '').toLowerCase();
                const customer = ['user', 'customer', 'visitor'].includes(role);
                const name = customer ? (selected.fullName || selected.name || 'Customer') : (item.employeeName || 'Your team');
                return <div key={`${item._id || item.id || index}`} className={`flex items-start gap-2.5 ${customer ? '' : 'justify-end'}`}>{customer ? <span className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-200 text-slate-600"><UserRound size={15} /></span> : null}<div className="max-w-[82%]"><p className={`mb-1 text-[11px] font-semibold text-slate-500 ${customer ? 'ml-1' : 'mr-1 text-right'}`}>{name}</p><div className={`rounded-2xl px-4 py-3 text-sm leading-relaxed shadow-sm ${customer ? 'rounded-tl-md border border-slate-200 bg-white text-slate-800' : 'rounded-tr-md bg-emerald-700 text-white'}`}>{text}</div><p className={`mt-1 text-[10px] text-slate-400 ${customer ? 'ml-1' : 'mr-1 text-right'}`}>{formatDate(item.createdAt || item.timestamp)}</p></div>{!customer ? <span className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-700"><UserRound size={15} /></span> : null}</div>;
              }) : <>
                <div className="flex items-start gap-2.5"><span className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-200 text-slate-600"><UserRound size={15} /></span><div className="max-w-[82%]"><p className="mb-1 ml-1 text-[11px] font-semibold text-slate-500">{selected.fullName || selected.name || 'Customer'}</p><div className="rounded-2xl rounded-tl-md border border-slate-200 bg-white px-4 py-3 text-sm leading-relaxed text-slate-800 shadow-sm">{selected.question || 'No question was saved.'}</div></div></div>
              </>}
              {savedReplies.map((reply, index) => <div key={reply._id || reply.id || `reply-${index}`} className="flex items-start justify-end gap-2.5"><div className="max-w-[82%]"><p className="mb-1 mr-1 text-right text-[11px] font-semibold text-slate-500">{reply.employeeName || 'Your team'}</p><div className="rounded-2xl rounded-tr-md bg-emerald-700 px-4 py-3 text-sm leading-relaxed text-white shadow-sm">{reply.message || reply.text}</div><p className="mt-1 mr-1 flex items-center justify-end gap-1 text-[10px] text-slate-400">{formatDate(reply.createdAt)} <CheckCheck size={12} /></p></div><span className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-700"><UserRound size={15} /></span></div>)}
              <div className="mx-auto max-w-md rounded-xl border border-dashed border-slate-300 bg-white/70 px-4 py-3 text-center text-xs leading-relaxed text-slate-500">Reply to the customer using the composer below. Your response will be attached to this conversation.</div>
            </div>
            <form onSubmit={sendReply} className="border-t border-slate-200 bg-white p-3 sm:p-5"><label htmlFor="employee-reply" className="mb-2 block text-xs font-semibold text-slate-600">Your reply</label><div className="flex items-end gap-2 rounded-2xl border border-slate-200 bg-slate-50 p-2 focus-within:border-red-300 focus-within:ring-2 focus-within:ring-red-100 sm:gap-3"><textarea id="employee-reply" rows={2} value={draft} onChange={(event) => setDraft(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); event.currentTarget.form?.requestSubmit(); } }} placeholder="Write a helpful reply…" className="max-h-36 min-h-[48px] min-w-0 flex-1 resize-y bg-transparent px-2 py-2 text-sm leading-relaxed text-slate-800 outline-none placeholder:text-slate-400" /><button type="submit" disabled={!draft.trim() || sending} className="inline-flex h-10 shrink-0 items-center gap-2 rounded-xl bg-red-600 px-3 text-sm font-semibold text-white transition hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50 sm:px-4"><Send size={15} /><span className="hidden sm:inline">{sending ? 'Sending…' : 'Send reply'}</span></button></div><p className="mt-2 text-[10px] text-slate-400">Enter to send · Shift + Enter for a new line</p></form>
          </> : <div className="flex flex-1 flex-col items-center justify-center p-8 text-center"><span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-white text-slate-400 shadow-sm"><MessageCircle size={25} /></span><h2 className="mt-4 font-semibold text-slate-800">Select a conversation</h2><p className="mt-1 max-w-xs text-sm text-slate-500">Choose a customer from the list to view their question and follow up.</p></div>}
        </div>
      </section>
    </div>
  );
}
