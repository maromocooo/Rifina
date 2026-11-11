import Link from 'next/link';
export default function Home() {
  return <main><h1>Latest posts</h1><Link href="/posts/hello-world">Hello world</Link></main>;
}
