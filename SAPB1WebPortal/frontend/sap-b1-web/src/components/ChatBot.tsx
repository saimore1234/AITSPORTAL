import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bot, Send, X, Sparkles } from 'lucide-react';

/**
 * "AITS ChatBot" — a demonstration assistant. It answers common questions about the portal from ready-made replies
 * (keyword matching, no external AI service, no company data is read or sent anywhere) and offers one-click links to the right page.
 */
type Action = { label: string; to: string };
type Reply = { text: string; actions?: Action[] };
type Msg = { id: number; from: 'bot' | 'me'; text: string; actions?: Action[] };

const TOPICS: { keys: string[]; reply: Reply }[] = [
  { keys: ['hello', 'hi', 'hey', 'good morning', 'good afternoon', 'namaste'],
    reply: { text: 'Hello! I am AITS ChatBot. I can explain service calls, AMC cover, automatic billing, CRM and sales. What would you like to know?' } },
  { keys: ['bill', 'charge', 'invoice', 'automatic invoice', 'payment'],
    reply: { text: 'When a service call is closed with the customer\'s OTP, the portal works out the charges automatically. Machines on an active AMC or under warranty are free; anything else is billed using the machine\'s service charge plus parts and GST. The invoice then appears in Sales → A/R Invoices and the customer gets a payment link on WhatsApp.',
      actions: [{ label: 'Open A/R Invoices', to: '/sales/invoices' }] } },
  { keys: ['covered', 'cover', 'warranty', 'free'],
    reply: { text: 'Cover is decided per machine, not per customer. A machine is free when it is listed on an Active AMC contract on the visit date, or when its warranty dates include that date. Otherwise the call is chargeable. Spare parts can still be billed if they are on the AMC\'s excluded list.',
      actions: [{ label: 'Open AMC contracts', to: '/service/amc' }] } },
  { keys: ['amc', 'contract', 'maintenance contract', 'renew'],
    reply: { text: 'To create an AMC: Service → AMC → New contract. Choose the customer and site, set the type, visit frequency and dates, add the machines it covers, then Submit for approval and Approve & schedule calls. It becomes Active between its start and end dates.',
      actions: [{ label: 'New AMC contract', to: '/service/amc' }] } },
  { keys: ['ticket', 'complaint', 'service call', 'calls', 'breakdown', 'assign', 'technician', 'visit'],
    reply: { text: 'Customers raise tickets in the customer portal. The office routes and assigns them in the Control Tower, and the technician accepts, checks in with GPS, inspects each machine with before and after photos, adds spare parts and closes the call with the customer\'s OTP.',
      actions: [{ label: 'Open service calls', to: '/service/calls' }, { label: 'Open Control Tower', to: '/service' }] } },
  { keys: ['otp', 'whatsapp', 'message', 'report'],
    reply: { text: 'The customer\'s OTP and the service report are sent on WhatsApp from the number linked in Service → Messaging. Once the call is closed the report is sent to the customer automatically.' } },
  { keys: ['customer', 'add customer', 'create customer', 'new customer'],
    reply: { text: 'Service customers are created under Service → Customers with their sites, machines and contracts. In CRM, a lead becomes an opportunity and then a customer record.',
      actions: [{ label: 'Open Service customers', to: '/service/customers' }, { label: 'Open CRM leads', to: '/crm/lead' }] } },
  { keys: ['crm', 'lead', 'opportunity', 'funnel', 'pipeline', 'prospect'],
    reply: { text: 'In CRM you capture a Lead, qualify it, turn it into an Opportunity, and use Copy To to create a Sales Quotation. The dashboard shows the sales funnel, pipeline by stage, lead sources and the win/loss split.',
      actions: [{ label: 'Open CRM leads', to: '/crm/lead' }, { label: 'CRM dashboard', to: '/crm' }] } },
  { keys: ['sales', 'quotation', 'order', 'delivery', 'copy from', 'copy to'],
    reply: { text: 'Sales documents follow the usual chain: Quotation → Sales Order → Delivery → A/R Invoice. Use Copy To on a document to create the next one, or Copy From inside a new form to pull lines from an earlier document or a saved draft.',
      actions: [{ label: 'Sales quotations', to: '/sales/quotations' }] } },
  { keys: ['purchase', 'material request', 'supplier', 'vendor', 'grpo', 'goods receipt'],
    reply: { text: 'Purchasing follows: Material Request → Supplier Quotation → Purchase Order → Goods Receipt PO → A/P Invoice. Each step can be created from the one before it.',
      actions: [{ label: 'Purchase requests', to: '/purchase/requests' }] } },
  { keys: ['sap', 'post', 'sync'],
    reply: { text: 'In this demo the portal reads SAP data and saves new documents as portal drafts. Posting to SAP is switched off on purpose and can be enabled when you go live.' } },
  { keys: ['mobile', 'app', 'apk', 'phone', 'android'],
    reply: { text: 'The technician app runs on Android and works through the same server. Technicians sign in, see their assignments, and complete the whole visit from the phone, including photos and the customer OTP.' } },
  { keys: ['thank', 'thanks', 'great', 'bye'],
    reply: { text: 'You are welcome! Ask me anything else about the portal any time.' } },
];
/** Questions a field technician asks while on a visit. */
const TECH_TOPICS: { keys: string[]; reply: Reply }[] = [
  { keys: ['accept', 'start visit', 'start the visit', 'start a visit', 'begin the visit', 'begin visit', 'my assignments', 'new call'],
    reply: { text: 'Open the call from My assignments, tap Accept, then Start visit when you reach the customer. Only calls assigned to you are listed. Nothing can be edited until you have checked in.' } },
  { keys: ['check in', 'checkin', 'gps', 'location', 'navigate', 'map', 'direction'],
    reply: { text: 'Use Navigate to customer on the call to open the route in Maps. When you reach the site, check in: the app records your GPS location and time. Check in must be done before you can fill the inspection or close the visit.' } },
  { keys: ['inspection', 'inspect', 'checklist', 'observed', 'root cause', 'work performed'],
    reply: { text: 'For every machine on the call, fill Observed issue, Root cause, Work performed and the Result, then save. Each machine also needs a before photo and an after photo before you can check out.' } },
  { keys: ['photo', 'picture', 'image', 'upload', 'camera'],
    reply: { text: 'Add the before photo before you start work and the after photo when you finish, on each machine. If an upload is slow, wait for the progress to finish before leaving the screen; the photo is kept once the upload completes.' } },
  { keys: ['spare', 'part', 'replace', 'stock', 'kit', 'seal'],
    reply: { text: 'Tap Spare parts on the call, search the part, pick it from the list (it shows price and stock), choose the machine and the quantity, and add it. Parts used from the service store reduce stock. Under an AMC, parts on the contract\'s excluded list are still billed to the customer.' } },
  { keys: ['finish', 'close', 'checkout', 'check out', 'complete', 'customer otp', 'customer approval'],
    reply: { text: 'When every machine has its record and photos, tap Finish visit and check out. The customer receives an OTP on WhatsApp; ask them for the code and enter it. The call closes, the service report is sent to the customer and billing is worked out automatically.' } },
  { keys: ['otp not', 'no otp', 'not received', 'didn\'t get', 'otp is not', 'resend'],
    reply: { text: 'If the customer has not received the OTP: confirm their WhatsApp number on the customer record, wait a minute (the portal limits how often it sends one) and send it again. If it still does not arrive, ask the office to check that WhatsApp shows Connected under Service → Messaging.' } },
  { keys: ['customer not available', 'not at site', 'reschedule', 'postpone', 'cannot visit', 'cant visit'],
    reply: { text: 'If you cannot complete the visit, do not close the call. Tell the office; they can reschedule or reassign it from the Control Tower. Add a note on the call so the reason is on record.' } },
  { keys: ['covered under', 'will customer pay', 'does customer pay', 'amount', 'bill the customer'],
    reply: { text: 'After the call is closed, the Billing & Payment panel shows the result. Covered under AMC or warranty means no payment. Otherwise you will see the service charge, parts, tax and total that the customer is asked to pay.' } },
  { keys: ['cannot see', 'no calls', 'not showing', 'empty', 'login', 'sign in', 'sign out', 'logout', 'password'],
    reply: { text: 'You only see calls assigned to your own technician account. If a call is missing, ask the office to confirm it is assigned to you and that your technician profile is active. Use the red button at the top to sign out.' } },
  { keys: ['contact', 'call customer', 'phone number', 'address'],
    reply: { text: 'The contact name and phone number are on the call card; tap the number to call. The service address is below it, and Navigate to customer opens it in Maps.' } },
];
const FALLBACK: Reply = { text: 'I can help with service calls, AMC cover, automatic billing, WhatsApp messages, CRM, sales and purchase. Try one of the questions below.' };
const TECH_SUGGESTIONS = ['How do I start a visit?', 'How do I check in?', 'How do I add spare parts?', 'How do I close the call?', 'Customer OTP not received', 'Customer is not at site'];
const SUGGESTIONS = ['How is a call billed?', 'Is a machine covered?', 'How do I create an AMC?', 'How do I raise a service call?', 'What does the CRM do?'];

const answer = (q: string): Reply => {
  const t = q.toLowerCase();
  let best: { score: number; reply: Reply } | null = null;
  for (const topic of [...TOPICS, ...TECH_TOPICS]) {
    const score = topic.keys.reduce((n, k) => n + (t.includes(k) ? k.length : 0), 0);
    if (score > 0 && (!best || score > best.score)) best = { score, reply: topic.reply };
  }
  return best?.reply ?? FALLBACK;
};

export default function ChatBot({ mode = 'office' }: { mode?: 'office' | 'technician' }) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [typing, setTyping] = useState(false);
  const [text, setText] = useState('');
  const [msgs, setMsgs] = useState<Msg[]>([{ id: 1, from: 'bot', text: mode === 'technician' ? 'Hi, I am AITS ChatBot. Ask me anything about your visit: check-in, inspection, photos, spare parts or closing the call.' : 'Hi, I am AITS ChatBot. Ask me how the portal works.' }]);
  const end = useRef<HTMLDivElement>(null);
  const id = useRef(2);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [msgs, typing, open]);

  function ask(q: string) {
    const question = q.trim();
    if (!question || typing) return;
    setMsgs((m) => [...m, { id: id.current++, from: 'me', text: question }]);
    setText(''); setTyping(true);
    const r = answer(question);
    window.setTimeout(() => { setMsgs((m) => [...m, { id: id.current++, from: 'bot', text: r.text, actions: r.actions }]); setTyping(false); }, 650);
  }
  const submit = (e: FormEvent) => { e.preventDefault(); ask(text); };

  return (
    <>
      {open && (
        <section className="aits-chat" role="dialog" aria-label="AITS ChatBot">
          <header>
            <span className="aits-chat-avatar"><Bot size={20} /></span>
            <div><b>AITS ChatBot</b><small><i /> Online · {mode === 'technician' ? 'Field help for technicians' : 'Ask me about the portal'}</small></div>
            <button type="button" aria-label="Close chat" onClick={() => setOpen(false)}><X size={18} /></button>
          </header>
          <div className="aits-chat-body">
            {msgs.map((m) => (
              <div key={m.id} className={'aits-msg ' + m.from}>
                <p>{m.text}</p>
                {m.actions && <div className="aits-chat-actions">{m.actions.map((a) => <button key={a.to + a.label} type="button" onClick={() => { navigate(a.to); setOpen(false); }}>{a.label} →</button>)}</div>}
              </div>
            ))}
            {typing && <div className="aits-msg bot"><p className="aits-typing"><i /><i /><i /></p></div>}
            <div ref={end} />
          </div>
          <div className="aits-chat-suggest">{(mode === 'technician' ? TECH_SUGGESTIONS : SUGGESTIONS).map((s) => <button key={s} type="button" onClick={() => ask(s)}>{s}</button>)}</div>
          <form onSubmit={submit}>
            <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Type your question…" aria-label="Message" maxLength={300} />
            <button type="submit" aria-label="Send" disabled={!text.trim() || typing}><Send size={17} /></button>
          </form>
        </section>
      )}
      <button type="button" className="aits-chat-fab" aria-label={open ? 'Close AITS ChatBot' : 'Open AITS ChatBot'} onClick={() => setOpen((o) => !o)}>
        {open ? <X size={24} /> : <><Sparkles size={13} className="aits-chat-spark" /><Bot size={26} /></>}
      </button>
    </>
  );
}
