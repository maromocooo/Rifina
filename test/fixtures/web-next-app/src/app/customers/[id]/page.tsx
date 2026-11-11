import Link from 'next/link';

export default async function CustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <main>
      <h1>Customer</h1>
      <Link href={`/customers/${id}/edit`}>Edit</Link>
      <Link href="/deals">All deals</Link>
    </main>
  );
}
