/**
 * Metadata stored on every typesense collection, so collections on the shared typesense instance
 * can be traced back to the service that owns them. The service id is read from the environment and
 * added when the collections are created.
 */
export const metadata = {
	description: "DARIAH Knowledge Base",
	owners: ["stefan.probst@oeaw.ac.at"],
};
