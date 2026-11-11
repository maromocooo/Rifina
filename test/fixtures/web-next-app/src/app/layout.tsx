import Link from 'next/link';
import { Sidebar } from '@/components/Sidebar';

export const metadata = { title: 'CRM' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Sidebar />
        {children}
      </body>
    </html>
  );
}
