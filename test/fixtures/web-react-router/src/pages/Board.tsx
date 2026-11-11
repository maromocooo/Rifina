import { useNavigate, Outlet } from 'react-router-dom';
export default function Board() {
  const navigate = useNavigate();
  return (<main><h1>Board</h1><button onClick={() => navigate('/boards/1/cards/7')}>Open card</button><Outlet /></main>);
}
