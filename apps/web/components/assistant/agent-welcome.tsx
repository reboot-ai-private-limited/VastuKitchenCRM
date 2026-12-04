'use client';

import type { AssistantQuickPromptDto } from '@vastu/contracts';
import {
  BellRing,
  CalendarDays,
  ClipboardList,
  MessageCircle,
  Package,
  TrendingUp,
} from 'lucide-react';
import type { CSSProperties } from 'react';
import { VaastuAgentIcon } from './vaastu-agent-icon';
import styles from './agent-welcome.module.css';

const taskIcons = {
  dashboard: { Icon: BellRing, color: 'bg-amber-100 text-amber-800' },
  whatsapp: { Icon: MessageCircle, color: 'bg-emerald-100 text-emerald-800' },
  leads: { Icon: TrendingUp, color: 'bg-sky-100 text-sky-800' },
  complaints: { Icon: ClipboardList, color: 'bg-violet-100 text-violet-800' },
  stocks: { Icon: Package, color: 'bg-orange-100 text-orange-800' },
  attendance: { Icon: CalendarDays, color: 'bg-rose-100 text-rose-800' },
} as const;

function taskIcon(section: AssistantQuickPromptDto['section']) {
  return taskIcons[section as keyof typeof taskIcons] ?? taskIcons.complaints;
}

export function AgentWelcome({
  prompts,
  disabled,
  onPick,
}: {
  prompts: AssistantQuickPromptDto[];
  disabled: boolean;
  onPick: (prompt: string) => void;
}) {
  return (
    <div className="mx-auto flex max-w-xl flex-col items-center gap-4 py-2 text-center sm:pt-5">
      <div className={`${styles.scene} relative grid w-full max-w-80 place-items-center`}>
        <div aria-hidden className="bg-primary/15 absolute size-32 rounded-full blur-3xl" />
        {prompts.length > 0 && (
          <div
            aria-hidden
            className={`${styles.orbit} absolute`}
          >
            {prompts.map(({ id, section }, index) => {
              const { Icon, color } = taskIcon(section);
              return (
                <div
                  key={id}
                  className={styles.satellite}
                  style={
                    { '--angle': `${(360 * index) / prompts.length - 35}deg` } as CSSProperties
                  }
                >
                  <div
                    className={`${styles.task} ${color.split(' ')[1]} grid size-10 place-items-center sm:size-11`}
                  >
                    <Icon className="size-7 drop-shadow-sm" />
                  </div>
                </div>
              );
            })}
          </div>
        )}
        <div className={`${styles.mascot} absolute drop-shadow-lg`}>
          <VaastuAgentIcon size={104} />
        </div>
      </div>
      <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">
        What can I help you with?
      </h2>
      {prompts.length > 0 && (
        <div className="flex flex-wrap justify-center gap-2">
          {prompts.map(({ id, label, prompt, section }) => {
            const { Icon, color } = taskIcon(section);
            return (
              <button
                key={id}
                type="button"
                disabled={disabled}
                onClick={() => onPick(prompt)}
                className="border-border bg-card hover:border-primary/40 hover:bg-primary-soft focus-visible:ring-ring inline-flex min-h-10 items-center gap-2 rounded-xl border px-3 text-left text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none disabled:opacity-50"
              >
                <span className={`${color} grid size-6 shrink-0 place-items-center rounded-md`}>
                  <Icon className="size-3.5" aria-hidden />
                </span>
                {label}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
