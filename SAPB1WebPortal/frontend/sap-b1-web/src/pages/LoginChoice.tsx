import { Link } from 'react-router-dom';
import { Building2, Headphones, ArrowRight, ShieldCheck, Boxes, Wrench, ChartNoAxesCombined } from 'lucide-react';
import '../entry-experience.css';

function WorkspaceIllustration() {
  return <div className="ae-art" aria-hidden="true">
    <svg viewBox="0 0 440 250" className="ae-orbits" fill="none">
      <defs><linearGradient id="ae-line" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#e5c17b"/><stop offset="1" stopColor="#6da8ee"/></linearGradient></defs>
      <g stroke="url(#ae-line)" strokeWidth="1">
        <ellipse cx="220" cy="124" rx="178" ry="78" transform="rotate(-16 220 124)" opacity=".55"/>
        <ellipse cx="220" cy="124" rx="143" ry="61" transform="rotate(19 220 124)" opacity=".5"/>
        <circle cx="220" cy="124" r="91" strokeDasharray="3 7" opacity=".6"/>
        <circle cx="220" cy="124" r="68" opacity=".3"/>
      </g>
      <g fill="#e9c17b"><circle cx="63" cy="139" r="4"/><circle cx="344" cy="68" r="4"/><circle cx="287" cy="201" r="3"/></g>
    </svg>
    <div className="ae-art-core"><img src="/aits-logo.jpeg" alt="" /></div>
    <div className="ae-node ae-node-one"><Boxes size={18}/> Inventory</div>
    <div className="ae-node ae-node-two"><Wrench size={18}/> Service</div>
    <div className="ae-node ae-node-three"><ChartNoAxesCombined size={18}/> Reports</div>
  </div>;
}

export default function LoginChoice({connect}:{connect?:(path:string)=>void}={}) {
  const select=(path:string)=>connect?(e:React.MouseEvent)=>{e.preventDefault();connect(path)}:undefined;
  return <main className="aits-entry ae-entry">
    <section className="ae-shell">
      <div className="ae-story">
        <div className="ae-brand"><img src="/aits-logo.jpeg" alt="AITS logo"/><div><strong>AITS Portal</strong><span>Business &amp; service workspace</span></div></div>
        <WorkspaceIllustration />
        <div className="ae-story-copy"><span className="ae-label">AITS WORKSPACE</span><h2>Service and business<br/>in one place.</h2><p>Access your company workspace or follow your service visits securely.</p></div>
      </div>
      <div className="ae-choice">
        <div className="ae-label ae-gold">WELCOME TO AITS</div>
        <h1>Choose your sign-in</h1><p className="ae-lead">Select the workspace you want to access.</p>
        <div className="ae-options">
          <Link onClick={select("/login?mode=company")} to="/login?mode=company" className="ae-option"><span className="ae-icon"><Building2 size={25}/></span><span className="ae-option-text"><strong>Company login</strong><small>Staff and administrators</small></span><ArrowRight className="ae-arrow" size={21}/></Link>
          <Link onClick={select("/login?mode=technician")} to="/login?mode=technician" className="ae-option"><span className="ae-icon"><Wrench size={24}/></span><span className="ae-option-text"><strong>Technician login</strong><small>Assignments, inspections and service visits</small></span><ArrowRight className="ae-arrow" size={21}/></Link>
          <Link onClick={select("/customer")} to="/customer" className="ae-option ae-option-gold"><span className="ae-icon"><Headphones size={25}/></span><span className="ae-option-text"><strong>Customer login</strong><small>Track visits, tickets and contracts</small></span><ArrowRight className="ae-arrow" size={21}/></Link>
        </div>
        <p className="ae-security"><ShieldCheck size={17}/> Secure access to your workspace</p>
      </div>
    </section>
  </main>;
}
