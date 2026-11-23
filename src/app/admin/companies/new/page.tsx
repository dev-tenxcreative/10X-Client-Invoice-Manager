import { PageHeader } from "@/components/ui";
import { NewClientForm } from "@/components/client/new-client-form";
import { checkDuplicatesAction, createClientAction } from "@/app/actions/admin";
import { listClientsWithCompanies } from "@/lib/services/companies";
import { getSettings } from "@/lib/services/settings";

export const metadata = { title: "New client" };

/** `?client=<userId>` opens the form in "Existing client" mode with that client picked. */
export default async function NewClientPage({ searchParams }: { searchParams: Promise<{ client?: string }> }) {
  const sp = await searchParams;
  const [clients, settings] = await Promise.all([listClientsWithCompanies(), getSettings()]);
  return (
    <>
      <PageHeader
        title="New client"
        description="Add a new contact person and their company, or add another company for an existing client. Nothing is saved unless everything is valid."
        back={{ href: "/admin/companies", label: "Clients" }}
      />
      <NewClientForm
        action={createClientAction}
        checkDuplicates={checkDuplicatesAction}
        clients={clients}
        initialClientId={clients.some((c) => c.id === sp.client) ? sp.client : undefined}
        defaults={{ currency: settings.defaultCurrency, paymentTermsDays: settings.defaultPaymentTermsDays }}
      />
    </>
  );
}
