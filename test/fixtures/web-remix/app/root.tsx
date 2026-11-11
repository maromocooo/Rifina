import { Outlet, Link } from "@remix-run/react";
export default function App() { return <html><body><Link to="/notes">Notes</Link><Outlet /></body></html>; }
