import { Link } from 'react-router-dom';
import { Building2, Headphones, ArrowRight, ShieldCheck } from 'lucide-react';

export default function LoginChoice() {
  return <main className="aits-entry">
    <section className="aits-entry-inner">
      <div className="aits-entry-brand"><img src="/aits-logo.jpeg" alt="AITS logo" /><div><strong>AITS Portal</strong><span>Business and service workspace</span></div></div>
      <div className="aits-entry-heading"><span className="aits-eyebrow">Welcome to AITS</span><h1>Choose your sign-in</h1><p>Select the workspace you want to access.</p></div>
      <div className="aits-entry-options">
        <Link to="/login?mode=company" className="aits-entry-option"><span className="aits-entry-icon"><Building2 /></span><span><strong>Company login</strong><small>Staff, administrators and technicians</small></span><ArrowRight /></Link>
        <Link to="/customer" className="aits-entry-option"><span className="aits-entry-icon gold"><Headphones /></span><span><strong>Customer login</strong><small>Track visits, tickets and contracts</small></span><ArrowRight /></Link>
      </div>
      <p className="aits-entry-security"><ShieldCheck size={16} /> Secure access to your workspace</p>
    </section>
  </main>;
}
