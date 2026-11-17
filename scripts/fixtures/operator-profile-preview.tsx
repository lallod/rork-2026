import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import OperatorProfile from '../../apps/web/app/admin/OperatorProfile';
import { emptyOperatorDraft } from '../../apps/web/app/admin/operatorProfileModel';

let row = { legal_entity_name: 'Example Operator', legal_country: 'Norway', support_email: 'support@example.invalid',
  operator_details: {}, operator_revision: 0, updated_at: new Date().toISOString() };
const receipts = new Map<string, unknown>();
let dropConfirmation = false;
let readOnly = false;
let audits = 0;
const client = {
  auth: { onAuthStateChange() { return { data: { subscription: { unsubscribe() {} } } }; } },
  from() {
    const query = { select() { return query; }, eq() { return query; }, abortSignal() { return query; }, single() { return Promise.resolve({ data: structuredClone(row), error: null }); } };
    return query;
  },
  rpc(_name: string, { command }: { command: { operationId: string; expectedUpdatedAt: string; expectedRevision: number; values: ReturnType<typeof emptyOperatorDraft> } }) {
    return { async abortSignal() {
      if (readOnly) return { error: { message: 'OP_DENIED' }, data: null };
      if (receipts.has(command.operationId)) return { data: receipts.get(command.operationId), error: null };
      if (command.expectedRevision !== row.operator_revision || command.expectedUpdatedAt !== row.updated_at) return { error: { message: 'OP_CONFLICT' }, data: null };
      const { legal_entity_name, legal_country, support_email, ...operator_details } = command.values;
      row = { legal_entity_name, legal_country, support_email, operator_details, operator_revision: row.operator_revision + 1, updated_at: new Date().toISOString() };
      const receipt = { operationId: command.operationId, revision: row.operator_revision }; receipts.set(command.operationId, receipt); audits++;
      if (dropConfirmation) { dropConfirmation = false; throw new Error('Fixture lost confirmation'); }
      return { data: receipt, error: null };
    } };
  },
};

function Fixture() {
  const [role, setRole] = useState('super_admin');
  const [notice, setNotice] = useState('No fixture saves yet');
  return <main>
    <header><p>LOCAL PREVIEW / SYNTHETIC DATA</p><h1>Public operator</h1><p>Release Settings</p></header>
    <OperatorProfile client={client as never} adminRole={role} adminUserId="fixture-admin" onSaved={() => setNotice(`Fixture saves: ${audits}`)} />
    <aside aria-label="Isolated test controls">
      <h2>Preview controls</h2><p>Only this browser fixture changes. No Supabase connection.</p>
      <label>Test role<select value={role} onChange={event => { readOnly = event.target.value === 'admin'; setRole(event.target.value); }}><option value="super_admin">Super admin</option><option value="admin">Admin (read-only)</option></select></label>
      <button onClick={() => { row = { ...row, updated_at: new Date().toISOString() }; setNotice('Simulated change from another window'); }}>Simulate another window</button>
      <button onClick={() => { dropConfirmation = true; setNotice('Next save will lose its confirmation'); }}>Interrupt next confirmation</button>
      <output>{notice}</output>
    </aside>
  </main>;
}
createRoot(document.getElementById('root')!).render(<Fixture />);
