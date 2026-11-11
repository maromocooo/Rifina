import { redirect } from 'next/navigation';

export default function NewDealPage() {
  async function create() {
    'use server';
    redirect('/deals');
  }
  return <form action={create}><h1>New deal</h1></form>;
}
