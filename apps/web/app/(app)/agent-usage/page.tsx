import { notFound } from 'next/navigation';
import AgentUsagePage from './evaluation-view';

export default function Page() {
  if (process.env.NODE_ENV !== 'development') notFound();
  return <AgentUsagePage />;
}
