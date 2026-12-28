-- Align funding-linked paper access with the explicit paper access model:
-- direct paper members, parent-project owners, and creators of standalone
-- papers. Project collaborators only inherit access to a funding when the
-- funding links the project itself.
CREATE OR REPLACE FUNCTION public.can_access_funding(
  check_funding_id uuid,
  check_user_id uuid
)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.fundings funding
    WHERE funding.id = check_funding_id
      AND (
        funding.owner_user_id = check_user_id
        OR EXISTS (
          SELECT 1
          FROM public.funding_projects funding_project
          JOIN public.projects project
            ON project.id = funding_project.project_id
           AND project.tenant_id = funding_project.tenant_id
          WHERE funding_project.funding_id = funding.id
            AND funding_project.tenant_id = funding.tenant_id
            AND project.archived_at IS NULL
            AND (
              project.user_id = check_user_id
              OR public.is_project_collaborator(project.id, check_user_id)
            )
        )
        OR EXISTS (
          SELECT 1
          FROM public.funding_modules funding_module
          JOIN public.modules module
            ON module.id = funding_module.module_id
           AND module.tenant_id = funding_module.tenant_id
          LEFT JOIN public.projects project
            ON project.id = module.project_id
           AND project.tenant_id = module.tenant_id
          WHERE funding_module.funding_id = funding.id
            AND funding_module.tenant_id = funding.tenant_id
            AND module.archived_at IS NULL
            AND (module.project_id IS NULL OR project.archived_at IS NULL)
            AND public.check_module_access(
              module.tenant_id,
              module.id,
              check_user_id
            )
        )
      )
  );
$$;
--> statement-breakpoint

DROP POLICY IF EXISTS funding_modules_visibility ON public.funding_modules;
--> statement-breakpoint

CREATE POLICY funding_modules_visibility ON public.funding_modules
  USING (
    EXISTS (
      SELECT 1
      FROM public.fundings funding
      WHERE funding.id = funding_modules.funding_id
        AND funding.owner_user_id =
          NULLIF(current_setting('app.current_user_id', true), '')::uuid
    )
    OR (
      funding_modules.tenant_id =
        NULLIF(current_setting('app.current_tenant_id', true), '')::uuid
      AND EXISTS (
        SELECT 1
        FROM public.fundings funding
        WHERE funding.id = funding_modules.funding_id
          AND funding.tenant_id = funding_modules.tenant_id
          AND public.can_access_funding(
            funding.id,
            NULLIF(current_setting('app.current_user_id', true), '')::uuid
          )
      )
      AND EXISTS (
        SELECT 1
        FROM public.modules module
        LEFT JOIN public.projects project
          ON project.id = module.project_id
         AND project.tenant_id = module.tenant_id
        WHERE module.id = funding_modules.module_id
          AND module.tenant_id = funding_modules.tenant_id
          AND module.archived_at IS NULL
          AND (module.project_id IS NULL OR project.archived_at IS NULL)
          AND public.check_module_access(
            module.tenant_id,
            module.id,
            NULLIF(current_setting('app.current_user_id', true), '')::uuid
          )
      )
    )
  )
  WITH CHECK (
    funding_modules.tenant_id =
      NULLIF(current_setting('app.current_tenant_id', true), '')::uuid
    AND EXISTS (
      SELECT 1
      FROM public.fundings funding
      WHERE funding.id = funding_modules.funding_id
        AND funding.tenant_id = funding_modules.tenant_id
        AND funding.owner_user_id =
          NULLIF(current_setting('app.current_user_id', true), '')::uuid
    )
    AND EXISTS (
      SELECT 1
      FROM public.modules module
      LEFT JOIN public.projects project
        ON project.id = module.project_id
       AND project.tenant_id = module.tenant_id
      WHERE module.id = funding_modules.module_id
        AND module.tenant_id = funding_modules.tenant_id
        AND module.archived_at IS NULL
        AND (module.project_id IS NULL OR project.archived_at IS NULL)
        AND public.check_module_access(
          module.tenant_id,
          module.id,
          NULLIF(current_setting('app.current_user_id', true), '')::uuid
        )
    )
  );
