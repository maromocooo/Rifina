import Link from 'next/link';
export default function App({ Component, pageProps }) {
  return (<><header><Link href="/">Home</Link><Link href="/about">About</Link></header><Component {...pageProps} /></>);
}
