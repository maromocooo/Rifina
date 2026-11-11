import { NavLink, Outlet } from 'react-router-dom';
export default function Layout() {
  return (<div><nav><NavLink to="/">Boards</NavLink><NavLink to="/settings">Settings</NavLink></nav><Outlet /></div>);
}
