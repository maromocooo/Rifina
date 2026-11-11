'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

export default function CustomersPage() {
  const router = useRouter();
  const customers = [{ id: '1', name: 'Acme' }];
  return (
    <main>
      <h1>Customers</h1>
      <input type="search" placeholder="Search customers" />
      <table>
        <tbody>
          {customers.map((c) => (
            <tr key={c.id} onClick={() => router.push(`/customers/${c.id}`)}>
              <td>{c.name}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <button onClick={() => router.push('/customers/import')}>Import CSV</button>
    </main>
  );
}
