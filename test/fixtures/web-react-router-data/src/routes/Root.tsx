import { Outlet, Link } from "react-router-dom";
export default function Root() { return <div><Link to="/clients">Clients</Link><Outlet /></div>; }
