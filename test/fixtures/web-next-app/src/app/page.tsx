import Link from 'next/link';

export const metadata = { title: 'Dashboard' };

export default function DashboardPage() {
  return (
    <main>
      <h1>Dashboard</h1>
      <Link href="/deals/new">New deal</Link>
    </main>
  );
}
