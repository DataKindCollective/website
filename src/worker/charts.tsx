import type { Child } from 'hono/jsx';
import { healthText, showHours, type Health, type weeklyHours } from './analytics.ts';
import { showDate } from './util.ts';

export const Tiles = ({ items }: { items: [label: string, value: Child, note?: string][] }) => (
  <dl class="tiles">{items.map(([label, value, note]) => <div><dt>{label}</dt><dd>{value}</dd>{note && <dd class="tiles__note">{note}</dd>}</div>)}</dl>
);

const icons: Record<Health, string> = { not_started: '○', no_plan: '!', on_track: '✓', behind: '!', late: '!', review: '●', completed: '✓', closed: '–' };
export const HealthPill = ({ health }: { health: Health }) => (
  <span class={`pill${['behind', 'late', 'no_plan'].includes(health) ? ' pill--alert' : ''}`}><span aria-hidden="true">{icons[health]}</span> {healthText[health]}</span>
);

/** Progress against the calendar: the bar is work done, the tick is where today falls in the schedule. */
export const Progress = ({ done, total, progress, elapsed, showToday }: { done: number; total: number; progress: number; elapsed: number; showToday: boolean }) => (
  <div class="meter">
    <div class="meter__track" role="img" aria-label={`${progress}% of milestones done${showToday ? `, ${elapsed}% of the time used` : ''}`}>
      <div class="meter__bar" style={`width:${progress}%`}></div>
      {showToday && <div class="meter__today" style={`left:${elapsed}%`}></div>}
    </div>
    <p>{total ? `${done} of ${total} milestones done` : 'No milestones yet'}{showToday && `, ${elapsed}% of the time used`}</p>
  </div>
);

export function WeeklyChart({ title, weeks }: { title: string; weeks: ReturnType<typeof weeklyHours> }) {
  const top = Math.max(...weeks.map((w) => w.hours));
  const total = weeks.reduce((n, w) => n + w.hours, 0);
  const short = (date: string) => showDate(date).replace(/, \d+$/, '');
  return (
    <figure class="weekly">
      <figcaption><strong>{title}</strong><span>{showHours(total)} hours in the last 8 weeks</span></figcaption>
      {total ? <div class="scroll"><table>
        <thead class="visually-hidden"><tr><th scope="col">Week starting</th><th scope="col">Hours</th></tr></thead>
        <tbody>{weeks.map((w) => <tr><th scope="row">{short(w.start)}</th><td><span class="weekly__bar" style={`height:${(w.hours / top) * 100}%`}><span class="weekly__value">{showHours(w.hours)}</span></span></td></tr>)}</tbody>
      </table></div> : <p class="note">No hours logged yet.</p>}
    </figure>
  );
}
