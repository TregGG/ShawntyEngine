import { BrowserRouter, Routes, Route } from 'react-router-dom';
import Landing from './pages/Landing';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import Editor from './pages/Editor';
import Docs from './pages/Docs';
import Invite from './pages/Invite';
import './index.css';

function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/login" element={<Login />} />
        <Route path="/dashboard" element={<Dashboard />} />
        <Route path="/editor/:projectId" element={<Editor />} />
        <Route path="/invite/:token" element={<Invite />} />
        <Route path="/docs" element={<Docs />} />
        <Route path="/docs/:docId" element={<Docs />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
