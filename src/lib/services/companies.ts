import { ObjectId } from "mongodb";
import { cols, withTransaction } from "../db";
import { AppError, NotFoundError } from "../errors";
import { audit, type Actor } from "./audit";
import { createActivationToken, createUser, normaliseEmail, sendActivationEmail } from "./users";
import type { CompanyDoc, Currency, UserDoc } from "../types";

export interface CompanyInput {
  name: string;
  billingAddress: string;
  city: string;
  country: string;
  taxNumber?: string;
  billingEmails: string[];
  currency: Currency;
  paymentTermsDays: number;
  notes?: string;
}

export interface ContactInput {
  name: string;
  email: string;
  phone?: string;
  designation?: string;
}

function escapeRegex(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export async function checkDuplicates(input: { email?: string; companyName?: string }) {
  const c = await cols();
  const out: { email?: string; companyName?: string } = {};
  if (input.email && (await c.users.findOne({ email: normaliseEmail(input.email) }))) {
    out.email = "A client with this email already exists. Choose \"Existing client\" to add a new company for them.";
  }
  if (input.companyName && (await c.companies.findOne({ nameLower: input.companyName.trim().toLowerCase() }))) {
    out.companyName = "A company with this name already exists.";
  }
  return out;
}

/**
 * "New client": always creates a new company, for either
 *  - a new contact person (user + membership + optional invitation), or
 *  - an existing client, who then has one more company (clients can own several companies;
 *    they switch between them in the portal).
 * Everything runs in one transaction; the invitation email is sent after it commits.
 */
export async function createClient(
  actor: Actor,
  input: { company: CompanyInput; contact?: ContactInput; existingUserId?: ObjectId; sendInvite: boolean; isDemo?: boolean },
): Promise<{ company: CompanyDoc; user: UserDoc; invited: boolean; existingClient: boolean }> {
  if (!input.contact === !input.existingUserId) throw new AppError("Choose a new or an existing client.");
  const dup = await checkDuplicates({ email: input.contact?.email, companyName: input.company.name });
  if (dup.email) throw new AppError(dup.email, "contact.email");
  if (dup.companyName) throw new AppError(dup.companyName, "company.name");

  const result = await withTransaction(async (session) => {
    const c = await cols();
    let user: UserDoc | null;
    if (input.existingUserId) {
      user = await c.users.findOne({ _id: input.existingUserId }, { session });
      if (!user || user.role !== "client") throw new AppError("Please choose an existing client.", "existingUserId");
      if (user.status === "deactivated") throw new AppError("This client is deactivated. Reactivate them first.", "existingUserId");
    } else {
      user = await createUser({ ...input.contact!, role: "client", isDemo: input.isDemo }, session);
    }
    const now = new Date();
    const company: CompanyDoc = {
      _id: new ObjectId(),
      ...input.company,
      name: input.company.name.trim(),
      nameLower: input.company.name.trim().toLowerCase(),
      status: "active",
      isDemo: input.isDemo,
      createdAt: now,
      updatedAt: now,
    };
    await c.companies.insertOne(company, { session });
    await c.memberships.insertOne({ _id: new ObjectId(), userId: user._id, companyId: company._id, isPrimary: true, createdAt: now }, { session });
    const token = !input.existingUserId && input.sendInvite ? await createActivationToken(user._id, session) : null;
    await audit(actor, input.existingUserId ? "client.add_company" : "client.create", "company", company._id, undefined,
      { company: company.name, contact: user.email, existingClient: Boolean(input.existingUserId) }, session);
    return { company, user, token };
  });

  if (result.token) await sendActivationEmail(result.user, result.token);
  return { company: result.company, user: result.user, invited: Boolean(result.token), existingClient: Boolean(input.existingUserId) };
}

/** Clients for the "Existing client" picker, with the companies they already belong to. */
export async function listClientsWithCompanies() {
  const c = await cols();
  const users = await c.users.find({ role: "client", status: { $ne: "deactivated" } }).sort({ name: 1 }).limit(2000).toArray();
  const ms = await c.memberships.find({ userId: { $in: users.map((u) => u._id) } }).toArray();
  const cos = await c.companies.find({ _id: { $in: ms.map((m) => m.companyId) } }, { projection: { name: 1 } }).toArray();
  return users.map((u) => ({
    id: u._id.toHexString(),
    name: u.name,
    email: u.email,
    companies: ms.filter((m) => m.userId.equals(u._id)).map((m) => cos.find((x) => x._id.equals(m.companyId))?.name).filter((n): n is string => Boolean(n)),
  }));
}

export async function addContact(actor: Actor, companyId: ObjectId, contact: ContactInput, sendInvite: boolean) {
  const c = await cols();
  const company = await c.companies.findOne({ _id: companyId });
  if (!company) throw new NotFoundError("Company not found.");
  const existing = await c.users.findOne({ email: normaliseEmail(contact.email) });
  if (existing) {
    if (existing.role !== "client") throw new AppError("This email belongs to an admin.", "email");
    // Link an existing contact to one more company.
    const already = await c.memberships.findOne({ userId: existing._id, companyId });
    if (already) throw new AppError("This contact is already linked to this company.", "email");
    await c.memberships.insertOne({ _id: new ObjectId(), userId: existing._id, companyId, isPrimary: false, createdAt: new Date() });
    await audit(actor, "contact.link", "company", companyId, undefined, { contact: existing.email });
    return { user: existing, linked: true };
  }
  const res = await withTransaction(async (session) => {
    const user = await createUser({ ...contact, role: "client" }, session);
    await c.memberships.insertOne({ _id: new ObjectId(), userId: user._id, companyId, isPrimary: false, createdAt: new Date() }, { session });
    const token = sendInvite ? await createActivationToken(user._id, session) : null;
    await audit(actor, "contact.create", "company", companyId, undefined, { contact: user.email }, session);
    return { user, token };
  });
  if (res.token) await sendActivationEmail(res.user, res.token);
  return { user: res.user, linked: false };
}

export async function unlinkContact(actor: Actor, companyId: ObjectId, userId: ObjectId) {
  const c = await cols();
  const count = await c.memberships.countDocuments({ userId });
  if (count <= 1) throw new AppError("Every client contact must belong to at least one company. Deactivate the contact instead.");
  await c.memberships.deleteOne({ userId, companyId });
  await audit(actor, "contact.unlink", "company", companyId, { userId }, undefined);
}

export async function updateCompany(actor: Actor, companyId: ObjectId, patch: Partial<CompanyInput> & { reminderOffsets?: number[] | null }) {
  const c = await cols();
  const before = await c.companies.findOne({ _id: companyId });
  if (!before) throw new NotFoundError("Company not found.");
  const set: Record<string, unknown> = { ...patch, updatedAt: new Date() };
  if (patch.name) {
    const nameLower = patch.name.trim().toLowerCase();
    if (await c.companies.findOne({ nameLower, _id: { $ne: companyId } })) throw new AppError("Another company already has this name.", "name");
    set.name = patch.name.trim();
    set.nameLower = nameLower;
  }
  const unset: Record<string, ""> = {};
  if (patch.reminderOffsets === null) {
    delete set.reminderOffsets;
    unset.reminderOffsets = "";
  }
  await c.companies.updateOne({ _id: companyId }, { $set: set, ...(Object.keys(unset).length ? { $unset: unset } : {}) });
  await audit(actor, "company.update", "company", companyId, before, { ...before, ...set });
}

/** Clients may edit only their billing address and billing emails. */
export async function updateBillingByClient(actor: Actor, companyId: ObjectId, input: { billingAddress: string; city: string; country: string; billingEmails: string[] }) {
  const c = await cols();
  const before = await c.companies.findOne({ _id: companyId });
  if (!before) throw new NotFoundError();
  await c.companies.updateOne({ _id: companyId }, { $set: { ...input, updatedAt: new Date() } });
  await audit(actor, "company.billing_update_by_client", "company", companyId,
    { billingAddress: before.billingAddress, city: before.city, country: before.country, billingEmails: before.billingEmails }, input);
}

/** Archive / restore. Archived companies can then be deleted permanently (deleteArchivedCompany). */
export async function setCompanyArchived(actor: Actor, companyId: ObjectId, archived: boolean) {
  const c = await cols();
  await c.companies.updateOne({ _id: companyId }, { $set: { status: archived ? "archived" : "active", updatedAt: new Date() } });
  if (archived) await c.recurringPlans.updateMany({ companyId, status: "active" }, { $set: { status: "paused", updatedAt: new Date() } });
  await audit(actor, archived ? "company.archive" : "company.unarchive", "company", companyId);
}

/**
 * Permanently deletes an archived company and everything that belongs only to it: invoices,
 * payments, submissions, plans, proposals, reminder/email logs, file records, and contacts who
 * belong to no other company. Contacts linked to other companies keep their account. Audit logs
 * and document-number counters are kept. Stored file objects are removed after the commit
 * (best effort). Returns the storage keys of the deleted files.
 */
export async function deleteArchivedCompany(actor: Actor, companyId: ObjectId): Promise<{ name: string; fileKeys: string[] }> {
  return withTransaction(async (session) => {
    const c = await cols();
    const company = await c.companies.findOne({ _id: companyId }, { session });
    if (!company) throw new NotFoundError("Company not found.");
    if (company.status !== "archived") throw new AppError("Archive the company before deleting it.");

    const idsOf = (docs: { _id: ObjectId }[]) => docs.map((d) => d._id);
    const opts = { session, projection: { _id: 1 } };
    const [invoiceIds, proposalIds, paymentIds, submissionIds, planIds] = await Promise.all([
      c.invoices.find({ companyId }, opts).toArray().then(idsOf),
      c.proposals.find({ companyId }, opts).toArray().then(idsOf),
      c.payments.find({ companyId }, opts).toArray().then(idsOf),
      c.paymentSubmissions.find({ companyId }, opts).toArray().then(idsOf),
      c.recurringPlans.find({ companyId }, opts).toArray().then(idsOf),
    ]);
    const relatedIds = [...invoiceIds, ...proposalIds, ...paymentIds, ...submissionIds, ...planIds, companyId];

    const files = await c.files.find({ $or: [{ companyId }, { relatedId: { $in: relatedIds } }] }, { session }).toArray();

    // Contacts: drop this membership; delete the user when it was their only company.
    const memberships = await c.memberships.find({ companyId }, { session }).toArray();
    const userIds = memberships.map((m) => m.userId);
    const stillLinked = await c.memberships.distinct("userId", { userId: { $in: userIds }, companyId: { $ne: companyId } }, { session });
    const orphanIds = userIds.filter((u) => !stillLinked.some((s) => (s as ObjectId).equals(u)));
    const orphans = await c.users.find({ _id: { $in: orphanIds }, role: "client" }, { session }).toArray();
    const orphanUserIds = orphans.map((u) => u._id);

    await c.reminderLogs.deleteMany({ invoiceId: { $in: invoiceIds } }, { session });
    await c.emailLogs.deleteMany({ "related.id": { $in: relatedIds } }, { session });
    await c.invoices.deleteMany({ companyId }, { session });
    await c.proposals.deleteMany({ companyId }, { session });
    await c.payments.deleteMany({ companyId }, { session });
    await c.paymentSubmissions.deleteMany({ companyId }, { session });
    await c.recurringPlans.deleteMany({ companyId }, { session });
    await c.files.deleteMany({ _id: { $in: files.map((f) => f._id) } }, { session });
    await c.memberships.deleteMany({ companyId }, { session });
    await c.sessions.deleteMany({ userId: { $in: orphanUserIds } }, { session });
    await c.authTokens.deleteMany({ userId: { $in: orphanUserIds } }, { session });
    await c.users.deleteMany({ _id: { $in: orphanUserIds } }, { session });
    await c.companies.deleteOne({ _id: companyId }, { session });

    await audit(actor, "company.delete", "company", companyId, { name: company.name }, {
      invoices: invoiceIds.length, proposals: proposalIds.length, payments: paymentIds.length,
      submissions: submissionIds.length, plans: planIds.length, files: files.length,
      contactsDeleted: orphans.map((u) => u.email), contactsUnlinked: userIds.length - orphanUserIds.length,
    }, session);
    return { name: company.name, fileKeys: files.map((f) => f.key) };
  });
}

export async function listCompanies(opts: { q?: string; status?: "active" | "archived" | "all" } = {}) {
  const c = await cols();
  const filter: Record<string, unknown> = {};
  if (opts.status && opts.status !== "all") filter.status = opts.status;
  if (opts.q) filter.nameLower = { $regex: escapeRegex(opts.q.trim().toLowerCase()) };
  return c.companies.find(filter).sort({ name: 1 }).limit(500).toArray();
}

export async function getCompany(id: ObjectId) {
  const c = await cols();
  return c.companies.findOne({ _id: id });
}

export async function companyContacts(companyId: ObjectId) {
  const c = await cols();
  const ms = await c.memberships.find({ companyId }).toArray();
  const users = await c.users.find({ _id: { $in: ms.map((m) => m.userId) } }).sort({ name: 1 }).toArray();
  return users.map((u) => ({ ...u, isPrimary: ms.find((m) => m.userId.equals(u._id))?.isPrimary ?? false }));
}

/** To + CC list for documents sent to a company. */
export async function companyRecipients(companyId: ObjectId) {
  const c = await cols();
  const company = await c.companies.findOne({ _id: companyId });
  const contacts = (await companyContacts(companyId)).filter((u) => u.status !== "deactivated");
  const primary = contacts.find((u) => u.isPrimary) ?? contacts[0];
  const to = contacts.map((u) => u.email);
  const cc = company?.billingEmails ?? [];
  return {
    to: to.length ? to : cc,
    cc: to.length ? cc : [],
    primaryName: primary?.name ?? company?.name ?? "there",
    primary,
  };
}

export { escapeRegex };
