import { Navigate, Route, Routes } from 'react-router';
import Play from './routes/Play';
import Screen from './routes/Screen';
import Console from './routes/Console';
import SensorTest from './routes/SensorTest';
import AvatarOnly from './routes/AvatarOnly';

export default function App() {
  return (
    <Routes>
      <Route path="/play" element={<Play />} />
      <Route path="/screen" element={<Screen />} />
      <Route path="/console" element={<Console />} />
      <Route path="/sensortest" element={<SensorTest />} />
      <Route path="/avatar" element={<AvatarOnly />} />
      <Route path="*" element={<Navigate to="/play" replace />} />
    </Routes>
  );
}
