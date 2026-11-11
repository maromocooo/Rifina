import { lazy } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import Layout from './components/Layout';
import BoardList from './pages/BoardList';
import Board from './pages/Board';
import CardModal from './pages/CardModal';

const Settings = lazy(() => import('./pages/Settings'));

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Layout />}>
        <Route index element={<BoardList />} />
        <Route path="boards/:boardId" element={<Board />}>
          <Route path="cards/:cardId" element={<CardModal />} />
        </Route>
        <Route path="settings" element={<Settings />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
