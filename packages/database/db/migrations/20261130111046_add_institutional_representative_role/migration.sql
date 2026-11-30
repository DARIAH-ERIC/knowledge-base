ALTER TABLE "person_role_types" DROP CONSTRAINT "person_role_types_type_enum_check", ADD CONSTRAINT "person_role_types_type_enum_check" CHECK ("type" in ('is_affiliated_with', 'is_chair_of', 'is_vice_chair_of', 'is_member_of', 'is_contact_for', 'is_content_manager_for', 'national_coordinator', 'national_coordinator_deputy', 'national_coordination_staff', 'national_representative', 'national_representative_deputy', 'institutional_representative', 'institutional_representative_deputy'));--> statement-breakpoint
INSERT INTO "person_role_types" ("type")
VALUES
	('institutional_representative'),
	('institutional_representative_deputy')
ON CONFLICT DO NOTHING;--> statement-breakpoint

INSERT INTO "person_role_types_to_organisational_unit_types" ("role_type_id", "unit_type_id")
SELECT rt.id, ut.id
FROM "person_role_types" rt
CROSS JOIN "organisational_unit_types" ut
WHERE rt.type IN ('institutional_representative', 'institutional_representative_deputy')
	AND ut.type = 'national_consortium'
ON CONFLICT DO NOTHING;
