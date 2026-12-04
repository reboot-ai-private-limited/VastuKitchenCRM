import Image from 'next/image';

export function VaastuAgentIcon({ size }: { size: number }) {
  return (
    <Image
      src="/images/vaastu-agent-3d.png"
      alt=""
      width={size}
      height={size}
      className="shrink-0 object-contain"
    />
  );
}
