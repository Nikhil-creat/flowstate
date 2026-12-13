'use client';
import AuthGate from '@/components/AuthGate';
import Builder from '@/components/Builder';

export default function Page() {
  return <AuthGate><Builder /></AuthGate>;
}
