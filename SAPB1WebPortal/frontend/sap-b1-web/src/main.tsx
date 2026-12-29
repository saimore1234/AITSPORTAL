import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import Connect,{mobile,server} from './native/Connect';
import {MotionConfig} from 'framer-motion';
import App from './App';
import { AuthProvider } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { ToastProvider } from './context/ToastContext';
import NativeShell from './native/NativeShell';
import ApiConfigError from './native/ApiConfigError';
import { apiConfigProblem } from './native/platform';
import { initSession } from './native/session';
import './index.css';
import './experience.css';
import './aits-polish.css';
import './layouts/sidebar.css';

const root = ReactDOM.createRoot(document.getElementById('root')!);
import LoginChoice from './pages/LoginChoice';
function Setup(){
 const [path,choose]=React.useState('')
 return path?<Connect destination={path} back={()=>choose('')}/>:<LoginChoice connect={choose}/>
}
const configProblem = apiConfigProblem();

if (mobile && !server) {root.render(<BrowserRouter><Setup /></BrowserRouter>)} else if (!mobile && configProblem) {
  // Installed app built without a valid HTTPS API address: say so clearly instead of showing a broken login.
  root.render(<ApiConfigError message={configProblem} />);
} else {
  // The secure session store loads once, before the first render (instant on the website).
  void initSession().then(() => {
    root.render(
      <React.StrictMode>
        <MotionConfig reducedMotion="user"><ThemeProvider>
          <ToastProvider>
            <BrowserRouter>
              <NativeShell />
              <AuthProvider>
                <App />
              </AuthProvider>
            </BrowserRouter>
          </ToastProvider>
        </ThemeProvider></MotionConfig>
      </React.StrictMode>
    );
  });
}

import './layouts/horizon.css';
import './native/phone.css';
import './features/service/visits.css';

import './portal-dropdowns.css';
