// Asking for a project: used in nonprofit onboarding and for later requests.
import type { Db } from './db.ts';
import { has, projectTypes } from './options.ts';
import { Field, type Values } from './ui.tsx';
import { addDays, isDate, reader, today } from './util.ts';

export interface Project {
  id: number; org_id: number; stakeholder_id: number; title: string; type: string; objective: string; success: string;
  sensitive_data: string; workspace_url: string; start_date: string; end_date: string;
  status: 'requested' | 'open' | 'active' | 'review' | 'completed' | 'declined'; status_note: string; created_at: number; completed_at: number | null;
}

export const ProjectFields = ({ values }: { values: Values }) => <>
  <Field name="title" id="project-title" label="Project name" required max={100} values={values} />
  <Field name="type" label="Type of project" type="select" required options={projectTypes} values={values} />
  <Field name="objective" label="Objective" type="textarea" required values={values} hint="What is hard today, and what should this project change?" />
  <Field name="success" label="What success looks like" type="textarea" required values={values} hint="For example: staff can see monthly donations without building a spreadsheet." />
  <div class="row">
    <Field name="start_date" label="Ideal start date" type="date" required values={values} />
    <Field name="end_date" label="Ideal finish date" type="date" required values={values} />
  </div>
  <Field name="sensitive_data" label="Private data the team would need" type="textarea" rows={2} values={values}
    hint="For example: donor or client records. Leave blank if there is none. Please don't include the data itself." />
</>;

export function readProject(body: Record<string, unknown>) {
  const get = reader(body);
  const row = {
    title: get('title', 100), type: get('type'), objective: get('objective', 2000), success: get('success', 2000),
    sensitive_data: get('sensitive_data', 2000), start_date: get('start_date'), end_date: get('end_date'),
  };
  let error = '';
  if (!row.title || !row.objective || !row.success || !has(projectTypes, row.type)) error = 'Please fill in every required project field.';
  else if (!isDate(row.start_date) || !isDate(row.end_date)) error = 'Please enter both dates.';
  else if (row.end_date <= row.start_date) error = 'The finish date must be after the start date.';
  else if (row.end_date < today() || row.end_date > addDays(row.start_date, 730)) error = 'Please choose a finish date in the future, within two years of the start.';
  return { row, error };
}

export const saveProject = (db: Db, row: ReturnType<typeof readProject>['row'], orgId: number, stakeholderId: number, id?: number) => {
  if (!id) return db.insert('projects', { ...row, org_id: orgId, stakeholder_id: stakeholderId, created_at: Date.now() });
  db.run(`UPDATE projects SET ${Object.keys(row).map((k) => `${k} = ?`).join(',')} WHERE id = ?`, ...Object.values(row), id);
  return id;
};
