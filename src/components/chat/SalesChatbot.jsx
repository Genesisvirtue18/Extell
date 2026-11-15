'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Bell, Bot, Mail, MessageCircle, Send, UserRound, X, Volume2, VolumeX } from 'lucide-react';
import { getProducts, getChatbotConversation, submitChatbotLead, submitChatbotMessage } from '@/lib/api';
import { answerSalesQuestion, prepareProductKnowledge } from '@/lib/salesAssistant';
import { playNotificationSound, primeNotificationSound } from '@/lib/notificationSound';

const STORAGE_KEY = 'extell-sales-chat-lead-v1';
const CONVERSATION_KEY = 'extell-sales-chat-conversation-v1';
const GREETING = 'Hi! Ask about ExTell products, specifications, or pricing. A team member will follow up with a helpful response.';
const QUICK_QUESTIONS = [
  'How can I buy a product?',
  'How do I request a quote?',
  'What is the warranty?',
  'Do you ship internationally?'
];

const readStoredLead = () => {
  try {
    const value = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || 'null');
    return value?.name && value?.email ? value : null;
  } catch {
    return null;
  }
};

const readStoredConversation = () => {
  try {
    const value = JSON.parse(window.localStorage.getItem(CONVERSATION_KEY) || 'null');
    return value?.conversationId && value?.conversationToken ? value : null;
  } catch { return null; }
};

const findConversation = (value, depth = 0) => {
  if (!value || typeof value !== 'object' || depth > 4) return null;
  if (Array.isArray(value.messages) || Array.isArray(value.history) || Array.isArray(value.conversationHistory) || Array.isArray(value.conversation) || Array.isArray(value.replies)) return value;
  for (const key of ['conversation', 'lead', 'item', 'data', 'result']) {
    const found = findConversation(value[key], depth + 1);
    if (found) return found;
  }
  return null;
};

const findCredential = (value, names, depth = 0) => {
  if (!value || typeof value !== 'object' || depth > 6) return undefined;
  for (const name of names) {
    if (typeof value[name] === 'string' && value[name].trim()) return value[name].trim();
  }
  const nestedKeys = ['data', 'result', 'payload', 'conversation', 'lead', 'item'];
  for (const key of nestedKeys) {
    const found = findCredential(value[key], names, depth + 1);
    if (found) return found;
  }
  return undefined;
};

const normalizeMessages = (conversation) => {
  if (!conversation) return [];
  const history = conversation.messages || conversation.history || conversation.conversationHistory || conversation.conversation || [];
  const normalized = history.map((item) => {
    const role = String(item.role || item.sender || item.author || '').toLowerCase();
    const text = item.text || item.message || item.content || item.question || item.answer || '';
    if (!text) return null;
    const isCustomer = ['user', 'customer', 'visitor'].includes(role);
    const isEmployee = ['employee', 'admin', 'agent', 'staff'].includes(role);
    if (!isCustomer && !isEmployee) return null;
    return { role: isCustomer ? 'user' : 'assistant', isEmployee, text, source: isEmployee ? (item.employeeName ? `ExTell team · ${item.employeeName}` : 'ExTell team') : undefined };
  }).filter(Boolean);
  // Older records keep the first turn in top-level question/answer fields.
  if (!normalized.length && conversation.question) {
    normalized.push({ role: 'user', text: conversation.question });
  }
  (conversation.replies || []).forEach((reply) => {
    const text = reply.message || reply.text || reply.content;
    if (text && !normalized.some((message) => message.text === text && message.source === 'ExTell team')) {
      normalized.push({ role: 'assistant', isEmployee: true, text, source: reply.employeeName ? `ExTell team · ${reply.employeeName}` : 'ExTell team' });
    }
  });
  return normalized;
};

export default function SalesChatbot() {
  const [open, setOpen] = useState(false);
  const [lead, setLead] = useState(null);
  const [conversation, setConversation] = useState(null);
  const [leadForm, setLeadForm] = useState({ name: '', email: '' });
  const [messages, setMessages] = useState([{ role: 'assistant', text: GREETING }]);
  const [input, setInput] = useState('');
  const [chatError, setChatError] = useState('');
  const [replyAlert, setReplyAlert] = useState('');
  const [unreadReplies, setUnreadReplies] = useState(0);
  const [notificationPermission, setNotificationPermission] = useState('default');
  const [soundEnabled, setSoundEnabled] = useState(() => typeof window === 'undefined' || window.localStorage.getItem('extell-customer-chat-sound') !== 'off');
  const [knowledge, setKnowledge] = useState([]);
  const [sending, setSending] = useState(false);
  const [waitingForTeam, setWaitingForTeam] = useState(false);
  const [loadingCatalog, setLoadingCatalog] = useState(false);
  const [catalogLoaded, setCatalogLoaded] = useState(false);
  const listRef = useRef(null);
  const seenReplyIds = useRef(new Set());
  const replyBaselineReady = useRef(false);

  useEffect(() => {
    const storedLead = readStoredLead();
    const storedConversation = readStoredConversation();
    if (storedLead) {
      setLead(storedLead);
      setMessages([{ role: 'assistant', text: `Welcome back, ${storedLead.name.split(' ')[0]}. What can I help you with?` }]);
    }
    if (storedConversation) {
      setConversation(storedConversation);
      setOpen(true);
    }
    if ('Notification' in window) setNotificationPermission(Notification.permission);
    setKnowledge(prepareProductKnowledge(null));
  }, []);

  const refreshConversation = useCallback(async () => {
    if (!conversation?.conversationId || !conversation?.conversationToken) return;
    try {
      const response = await getChatbotConversation(conversation.conversationId, conversation.conversationToken);
      const record = findConversation(response);
      const history = normalizeMessages(record);
      if (history.length) setMessages(history);
      const employeeReplies = [
        ...(record?.replies || []).map((reply) => ({ ...reply, text: reply.message || reply.text })),
        ...(record?.messages || record?.history || record?.conversationHistory || record?.conversation || []).filter((message) => ['employee', 'admin', 'agent', 'staff'].includes(String(message.role || message.sender || message.author || '').toLowerCase())),
      ].filter((reply) => reply.text || reply.message || reply.content);
      const signatures = employeeReplies.map((reply) => String(reply._id || reply.id || `${reply.createdAt || reply.timestamp || ''}:${reply.text || reply.message || reply.content}`));
      if (!replyBaselineReady.current) {
        signatures.forEach((signature) => seenReplyIds.current.add(signature));
        replyBaselineReady.current = true;
        if (employeeReplies.length) setWaitingForTeam(false);
      } else {
        const newReplies = employeeReplies.filter((reply) => {
          const signature = String(reply._id || reply.id || `${reply.createdAt || reply.timestamp || ''}:${reply.text || reply.message || reply.content}`);
          if (seenReplyIds.current.has(signature)) return false;
          seenReplyIds.current.add(signature);
          return true;
        });
        if (newReplies.length) {
          setWaitingForTeam(false);
          if (soundEnabled) playNotificationSound();
          const latest = newReplies[newReplies.length - 1];
          const replyText = latest.text || latest.message || latest.content;
          setReplyAlert(replyText);
          setUnreadReplies((count) => count + newReplies.length);
          if ('Notification' in window && Notification.permission === 'granted') {
            const notification = new Notification('A reply from ExTell', { body: replyText, tag: `extell-reply-${conversation.conversationId}` });
            notification.onclick = () => { window.focus(); setOpen(true); };
          }
        }
      }
    } catch (error) {
      console.error('Unable to refresh chat conversation:', error);
    }
  }, [conversation, soundEnabled]);

  useEffect(() => {
    if (!conversation) return undefined;
    refreshConversation();
    const timer = window.setInterval(refreshConversation, 7000);
    return () => window.clearInterval(timer);
  }, [open, conversation, refreshConversation]);

  useEffect(() => {
    if (!open || catalogLoaded) return;
    let active = true;
    setLoadingCatalog(true);
    getProducts({ limit: 500 })
      .then((response) => {
        if (active) {
          setKnowledge(prepareProductKnowledge(response));
          setCatalogLoaded(true);
        }
      })
      .catch(() => {
        if (active) {
          setKnowledge(prepareProductKnowledge(null));
          setCatalogLoaded(true);
        }
      })
      .finally(() => {
        if (active) setLoadingCatalog(false);
      });
    return () => { active = false; };
  }, [open, catalogLoaded]);

  useEffect(() => {
    if (open && listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [messages, open]);

  useEffect(() => {
    if (!open) return undefined;
    const closeOnEscape = (event) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [open]);

  const handleLeadSubmit = async (event) => {
    event.preventDefault();
    const name = leadForm.name.trim();
    const email = leadForm.email.trim().toLowerCase();
    if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return;

    const savedLead = { name, email };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(savedLead));
    setLead(savedLead);
    setMessages([{ role: 'assistant', text: `Thanks, ${name.split(' ')[0]}. What product or solution can I help you with?` }]);
  };

  const handleQuestion = async (rawQuestion) => {
    const question = rawQuestion.trim();
    if (!question || !lead || sending) return;

    setInput('');
    setChatError('');
    setReplyAlert('');
    setMessages((current) => [...current, { role: 'user', text: question }]);
    setSending(true);

    let answer;
    try {
      await new Promise((resolve) => window.setTimeout(resolve, 350));
      answer = answerSalesQuestion(question, knowledge);
    } catch (error) {
      console.error('Unable to generate chatbot answer:', error);
      answer = {
        text: 'I could not prepare an answer from the product information right now. Your question will still be sent to the ExTell sales team.',
        source: 'ExTell sales assistant',
        products: []
      };
    }
    try {
      if (conversation?.conversationId && conversation?.conversationToken) {
        await submitChatbotMessage(conversation.conversationId, conversation.conversationToken, { message: question, answer: answer.text });
      } else {
        const response = await submitChatbotLead({ fullName: lead.name, email: lead.email, question, answer: answer.text });
        const credentials = {
          conversationId: findCredential(response, ['conversationId', 'conversation_id', '_id', 'id']),
          conversationToken: findCredential(response, ['conversationToken', 'conversation_token', 'privateToken', 'conversationAccessToken', 'accessToken', 'token']),
        };
        if (!credentials.conversationId || !credentials.conversationToken) {
          const responseKeys = response && typeof response === 'object' ? Object.keys(response).join(', ') : typeof response;
          throw new Error(`The chat service response is missing a conversation ID or token (response fields: ${responseKeys || 'none'}).`);
        }
        window.localStorage.setItem(CONVERSATION_KEY, JSON.stringify(credentials));
        setConversation(credentials);
      }
      setWaitingForTeam(true);
      await refreshConversation();
    } catch (error) {
      console.error('Unable to save chatbot lead:', error);
      setChatError(error?.message || 'Unable to connect to the conversation service.');
      setMessages((current) => [...current, { role: 'assistant', text: 'I could not save that message. Please try again, or use the contact page to reach our team.' }]);
    } finally {
      setSending(false);
    }
  };

  const handleSend = (event) => {
    event.preventDefault();
    handleQuestion(input);
  };

  return (
    <>
      {open ? <button type="button" aria-label="Close chat" onClick={() => setOpen(false)} className="fixed inset-0 z-[119] cursor-default bg-black/10" /> : null}
      <div className="fixed bottom-4 right-4 z-[120] font-sans" onClickCapture={() => { if (soundEnabled) primeNotificationSound(); }}>
      {open ? (
        <section aria-label="ExTell presales assistant" className="flex h-[min(680px,calc(100dvh-2rem))] w-[min(400px,calc(100vw-2rem))] flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl">
          <header className="flex shrink-0 items-center justify-between bg-slate-950 px-5 py-4 text-white">
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-red-600"><Bot size={22} /></span>
              <div>
                <h2 className="text-sm font-semibold">ExTell customer care</h2>
                <p className="mt-0.5 text-xs text-slate-300">Employee support for product questions</p>
              </div>
            </div>
            <button type="button" aria-label="Close chat" title="Close chat" onClick={() => setOpen(false)} className="flex h-10 w-10 items-center justify-center rounded-full border border-white/20 bg-white/10 text-white transition hover:bg-white/20 focus:outline-none focus:ring-2 focus:ring-white/70"><X size={21} strokeWidth={2.5} /></button>
          </header>

          {!lead ? (
            <form onSubmit={handleLeadSubmit} className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-6">
              <div>
                <p className="text-xs font-semibold tracking-wide text-red-600">Before we begin</p>
                <h3 className="mt-2 text-2xl font-semibold text-slate-950">How should we address you?</h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-600">Share your name and email, then ask about products, specifications, or pricing.</p>
              </div>
              <label className="text-sm font-medium text-slate-700">Name
                <input required autoComplete="name" value={leadForm.name} onChange={(event) => setLeadForm((value) => ({ ...value, name: event.target.value }))} className="mt-1.5 w-full rounded-xl border border-slate-300 px-3 py-2.5 outline-none focus:border-red-500 focus:ring-2 focus:ring-red-100" placeholder="Your name" />
              </label>
              <label className="text-sm font-medium text-slate-700">Work email
                <input required type="email" autoComplete="email" value={leadForm.email} onChange={(event) => setLeadForm((value) => ({ ...value, email: event.target.value }))} className="mt-1.5 w-full rounded-xl border border-slate-300 px-3 py-2.5 outline-none focus:border-red-500 focus:ring-2 focus:ring-red-100" placeholder="you@company.com" />
              </label>
              <p className="text-xs leading-relaxed text-slate-500">We’ll save these details in this browser. Your questions will be recorded with your contact details so the ExTell sales team can follow up.</p>
              <button type="submit" className="rounded-xl bg-red-600 px-4 py-3 text-sm font-semibold text-white transition hover:bg-red-700">Start a conversation</button>
            </form>
          ) : (
            <>
              <div ref={listRef} aria-live="polite" className="flex-1 space-y-4 overflow-y-auto bg-slate-50 p-4">
                {messages.filter((message) => !message.isEmployee || message.source !== 'ExTell sales assistant').map((message, index) => (
                  <div key={`${message.role}-${index}`} className={`flex gap-2 ${message.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                    {message.role === 'assistant' ? <span className="mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-200 text-slate-700"><Bot size={15} /></span> : null}
                    <div className={`max-w-[85%] rounded-2xl px-3.5 py-3 text-sm leading-relaxed ${message.role === 'user' ? 'rounded-br-md bg-red-600 text-white' : 'rounded-bl-md border border-slate-200 bg-white text-slate-800 shadow-sm'}`}>
                      <p>{message.text}</p>
                      {message.isEmployee ? <p className="mt-2 text-[11px] font-medium text-emerald-700">{message.source || 'ExTell team'}</p> : null}
                    </div>
                    {message.role === 'user' ? <span className="mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-red-100 text-red-700"><UserRound size={15} /></span> : null}
                  </div>
                ))}
                {!messages.some((message) => message.role === 'user') ? (
                  <div className="flex flex-wrap gap-2 pl-9">
                    {QUICK_QUESTIONS.map((question) => (
                      <button key={question} type="button" disabled={sending} onClick={() => handleQuestion(question)} className="rounded-full border border-slate-200 bg-white px-3 py-2 text-left text-xs font-medium text-slate-700 transition hover:border-red-300 hover:text-red-700 disabled:opacity-50">
                        {question}
                      </button>
                    ))}
                  </div>
                ) : null}
                {sending ? <div className="flex items-center gap-2.5"><span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-200 text-slate-700"><Bot size={15} /></span><div className="rounded-2xl rounded-bl-md border border-slate-200 bg-white px-3.5 py-3 text-xs text-slate-600 shadow-sm">Checking product information <span className="inline-flex gap-0.5"><span className="animate-bounce">.</span><span className="animate-bounce [animation-delay:120ms]">.</span><span className="animate-bounce [animation-delay:240ms]">.</span></span></div></div> : null}
                {!sending && waitingForTeam ? <div className="flex items-center gap-2.5"><span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-700"><UserRound size={15} /></span><div className="rounded-2xl rounded-bl-md border border-emerald-100 bg-white px-3.5 py-3 text-xs text-slate-600 shadow-sm">The ExTell team is checking the details for you <span className="inline-flex gap-0.5"><span className="animate-bounce">.</span><span className="animate-bounce [animation-delay:120ms]">.</span><span className="animate-bounce [animation-delay:240ms]">.</span></span></div></div> : null}
                {loadingCatalog ? <p className="text-center text-[11px] text-slate-400">Refreshing product catalog…</p> : null}
                {chatError ? <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs leading-relaxed text-rose-700">{chatError}</p> : null}
                {replyAlert ? <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs leading-relaxed text-emerald-800"><strong>New reply from the ExTell team</strong><p className="mt-1">{replyAlert}</p><button type="button" onClick={() => { setReplyAlert(''); setUnreadReplies(0); }} className="mt-1 font-semibold underline">Got it</button></div> : null}
              </div>
              <form onSubmit={handleSend} className="flex items-end gap-2 border-t border-slate-200 bg-white p-3">
                <label className="sr-only" htmlFor="sales-chat-input">Ask a product question</label>
                <textarea id="sales-chat-input" rows={1} value={input} onChange={(event) => setInput(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); event.currentTarget.form?.requestSubmit(); } }} placeholder="Ask about a product…" className="max-h-28 min-h-11 flex-1 resize-y rounded-xl border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-red-500 focus:ring-2 focus:ring-red-100" />
                <button type="submit" disabled={!input.trim() || sending} aria-label="Send question" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-red-600 text-white transition hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"><Send size={17} /></button>
              </form>
              <div className="flex items-center justify-between gap-3 border-t border-slate-100 bg-white px-4 py-3">
                <p className="flex items-center gap-1.5 text-[10px] text-slate-400"><Mail size={11} /> Replies from the ExTell team</p>
                <div className="flex items-center gap-3">{notificationPermission === 'default' && 'Notification' in (typeof window === 'undefined' ? {} : window) ? <button type="button" onClick={() => Notification.requestPermission().then(setNotificationPermission)} className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-red-700 hover:underline"><Bell size={13} /> Turn on alerts</button> : notificationPermission === 'granted' ? <span className="text-[10px] text-emerald-700">Alerts on</span> : <span className="text-[10px] text-slate-400">Alerts unavailable</span>}<button type="button" onClick={() => { const next = !soundEnabled; setSoundEnabled(next); window.localStorage.setItem('extell-customer-chat-sound', next ? 'on' : 'off'); if (next) primeNotificationSound(); }} className="text-slate-500 hover:text-red-700" title={soundEnabled ? 'Turn sound off' : 'Turn sound on'} aria-label={soundEnabled ? 'Turn notification sound off' : 'Turn notification sound on'} aria-pressed={soundEnabled}>{soundEnabled ? <Volume2 size={15} /> : <VolumeX size={15} />}</button></div>
              </div>
            </>
          )}
        </section>
      ) : (
        <button type="button" onClick={() => { setOpen(true); setUnreadReplies(0); }} className="relative flex h-14 w-14 items-center justify-center rounded-full bg-red-600 text-white shadow-xl shadow-red-900/30 ring-4 ring-white transition hover:-translate-y-0.5 hover:bg-red-700" aria-label="Open product chat" title="Ask a product question">
          <MessageCircle size={25} strokeWidth={2.25} />
          <span className="absolute right-0 top-0 h-3.5 w-3.5 rounded-full border-2 border-white bg-emerald-500" aria-hidden="true" />
          {unreadReplies > 0 ? <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-slate-950 px-1 text-[10px] font-bold text-white">{unreadReplies}</span> : null}
        </button>
      )}
      </div>
    </>
  );
}
