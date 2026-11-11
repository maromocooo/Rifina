import Link from 'next/link';

export function Sidebar() {
  return (
    <nav>
      <Link href="/">Dashboard</Link>
      <Link href="/customers">Customers</Link>
      <Link href="/deals">Deals</Link>
      <Link href="/settings">Settings</Link>
    </nav>
  );
}
