-- <!-- AGENT: BACKEND -->
-- Fix the Claims functions that `supabase db lint` flags (2 errors, 20 warnings).
-- These bugs came over unchanged from HG Claims' own migrations (055); the same fixes
-- belong in the HG-Claims repo. Behaviour is unchanged except the two real bug fixes:
--   * claims.build_workflow(uuid,uuid,uuid,numeric) is dropped. It wrote to a column
--     (step_order) that does not exist and left workflow_id empty, so every call failed.
--     Nothing in SQL calls it and authenticated users cannot execute it; Claims uses
--     claims_private.build_workflow(uuid) instead.
--   * claims_private.legacy_commands_v2 used ON CONFLICT (storage_path), which no longer
--     matches a unique index, so saving a receipt attachment through it raised an error.
-- Each function below is its current definition with only the noted lines changed;
-- CREATE OR REPLACE keeps owners, grants and settings.
-- Rollback: re-run the previous definitions from 055_claims_schema.sql.

DROP FUNCTION IF EXISTS claims.build_workflow(uuid, uuid, uuid, numeric);

-- legacy_commands_v2: ON CONFLICT now matches the (claim_id, storage_path) unique index that Claims migration 028 put in place of the storage_path-only one.
-- Also: drop unused v_transfer_count; type the '{}' returns as jsonb.
CREATE OR REPLACE FUNCTION claims_private.legacy_commands_v2(action text, payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
DECLARE
  uid uuid; admin boolean; finance boolean; config jsonb;
  c claims.claims%ROWTYPE; s claims.claim_workflow_steps%ROWTYPE;
  next_step claims.claim_workflow_steps%ROWTYPE;
  cid uuid; total numeric; action_code text; previous_status text; submitter uuid;
  row_id uuid; entity jsonb; table_name text; item jsonb;
  v_bank_code text; v_bank_name text; v_holder_name text; v_acct text;
  v_batch_id uuid; v_batch claims.reimbursement_batches%ROWTYPE;
  v_inst claims.reimbursement_batch_instructions%ROWTYPE;
  v_claim_ids uuid[]; v_claim_count integer;
  v_total_cents bigint; v_batch_num text; v_digest text; v_line_order integer;
  v_pay_desc text; v_inst_id uuid; v_group record;
  v_unsettled_count integer; v_paid_count integer; v_failed_count integer;
  v_claimant_id uuid; v_payee_prof claims.profiles%ROWTYPE;
BEGIN
  IF NOT claims_private.active_user() THEN RAISE EXCEPTION 'Active account required' USING ERRCODE='42501'; END IF;
  uid=auth.uid(); admin=claims_private.has_role('SYSTEM_ADMIN'); finance=claims_private.has_role('FINANCE_OFFICER');
  SELECT value INTO config FROM claims.system_settings WHERE key='claim_form_config';

  IF action IN ('save_draft','submit_claim') THEN
    IF payload->>'request_key' IS NOT NULL THEN
      BEGIN
        PERFORM (payload->>'request_key')::uuid;
      EXCEPTION WHEN invalid_text_representation THEN
        RAISE EXCEPTION 'Invalid request key format';
      END;
    END IF;

    IF NOT (admin OR claims_private.has_role('MINISTRY_LEADER')) THEN
      RAISE EXCEPTION 'Ministry Leader or System Admin access is required to submit claims' USING ERRCODE='42501';
    END IF;
    IF payload->>'id' IS NOT NULL THEN
      cid=(payload->>'id')::uuid;
    ELSIF payload->>'request_key' IS NOT NULL THEN
      PERFORM pg_advisory_xact_lock(hashtextextended(uid::text || (payload->>'request_key'),0));
      SELECT id INTO cid FROM claims.claims WHERE (submitted_by_user_id=uid OR claimant_id=uid)
        AND request_key=(payload->>'request_key')::uuid;
      IF cid IS NOT NULL AND EXISTS(SELECT 1 FROM claims.claims WHERE id=cid AND status NOT IN ('DRAFT','RETURNED_FOR_CLARIFICATION')) THEN
        RETURN jsonb_build_object('id',cid);
      END IF;
    END IF;
    IF cid IS NOT NULL THEN
      SELECT * INTO c FROM claims.claims WHERE id=cid FOR UPDATE;
      IF c.id IS NULL OR (c.submitted_by_user_id<>uid AND c.claimant_id<>uid) OR c.status NOT IN ('DRAFT','RETURNED_FOR_CLARIFICATION') THEN
        RAISE EXCEPTION 'This claim cannot be edited' USING ERRCODE='42501';
      END IF;
      IF payload->>'version' IS NULL OR c.version<>(payload->>'version')::integer THEN
        RAISE EXCEPTION 'This claim changed. Refresh it before saving' USING ERRCODE='PT409';
      END IF;
    END IF;

    IF NOT EXISTS(SELECT 1 FROM claims.ministries WHERE id=(payload->>'ministry_id')::uuid AND is_active) THEN
      RAISE EXCEPTION 'Choose an active ministry';
    END IF;
    IF jsonb_typeof(payload->'expenses') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Invalid receipt list'; END IF;
    IF jsonb_array_length(payload->'expenses')>100 THEN RAISE EXCEPTION 'Invalid receipt list'; END IF;

    -- Resolve linked Claimant / Payee Profile if selected from dropdown
    v_claimant_id := uid;
    IF NULLIF(trim(COALESCE(payload->>'payee_profile_id', '')), '') IS NOT NULL THEN
      SELECT * INTO v_payee_prof FROM claims.profiles WHERE id = (payload->>'payee_profile_id')::uuid AND status = 'ACTIVE';
      IF v_payee_prof.id IS NOT NULL THEN
        v_claimant_id := v_payee_prof.id;
      END IF;
    ELSIF NULLIF(trim(COALESCE(payload->>'claimant_id', '')), '') IS NOT NULL THEN
      SELECT * INTO v_payee_prof FROM claims.profiles WHERE id = (payload->>'claimant_id')::uuid AND status = 'ACTIVE';
      IF v_payee_prof.id IS NOT NULL AND (v_payee_prof.id = uid OR COALESCE(v_payee_prof.is_payee_only, FALSE) = TRUE) THEN
        v_claimant_id := v_payee_prof.id;
      END IF;
    END IF;
    IF v_payee_prof.id IS NULL THEN
      SELECT * INTO v_payee_prof FROM claims.profiles WHERE id = v_claimant_id;
    END IF;

    v_bank_code := claims_private.resolve_canonical_swift_code(COALESCE(
      NULLIF(trim(payload->>'bank_code'),''),
      NULLIF(trim(payload->>'bank_name'),''),
      v_payee_prof.bank_code,
      v_payee_prof.bank_name
    ));
    IF v_bank_code IS NOT NULL THEN
      SELECT bank_name INTO v_bank_name FROM claims.bank_directory WHERE swift_code = v_bank_code;
    ELSE
      v_bank_name := COALESCE(NULLIF(trim(COALESCE(payload->>'bank_name','')),''), v_payee_prof.bank_name);
    END IF;
    v_holder_name := COALESCE(
      NULLIF(trim(COALESCE(payload->>'bank_account_holder_name','')),''),
      NULLIF(trim(COALESCE(v_payee_prof.bank_account_holder_name,'')),''),
      NULLIF(trim(COALESCE(payload->>'claimant_name','')),''),
      v_payee_prof.full_name
    );
    v_acct := COALESCE(
      NULLIF(regexp_replace(trim(COALESCE(payload->>'bank_account_number','')), '[\s\-]', '', 'g'), ''),
      NULLIF(regexp_replace(trim(COALESCE(v_payee_prof.bank_account_number,'')), '[\s\-]', '', 'g'), '')
    );

    IF action='submit_claim' THEN
      IF NOT COALESCE((payload->>'declaration_accepted')::boolean,false) OR
        length(trim(COALESCE(payload->>'claimant_name', v_payee_prof.full_name, '')))=0 OR length(trim(COALESCE(payload->>'purpose','')))=0 OR
        jsonb_array_length(payload->'expenses')=0 THEN
        RAISE EXCEPTION 'Complete the claimant name, purpose, receipts, and accept the declaration';
      END IF;
      IF v_acct IS NOT NULL AND v_acct !~ '^[A-Za-z0-9]{5,34}$' THEN
        RAISE EXCEPTION 'Enter a valid bank account number (5 to 34 characters)';
      END IF;
    END IF;

    previous_status=COALESCE(c.status,'DRAFT');
    IF cid IS NULL THEN
      INSERT INTO claims.claims(
        submitted_by_user_id, claimant_id, claimant_name, claimant_email, claimant_phone,
        bank_name, bank_code, bank_account_holder_name, bank_account_number,
        beneficiary_new_ic, beneficiary_old_ic, beneficiary_business_reg, beneficiary_others, beneficiary_address,
        ministry_id, claim_date, purpose, internal_reference, request_key
      )
      VALUES(
        uid, v_claimant_id, COALESCE(NULLIF(trim(COALESCE(payload->>'claimant_name','')),''), v_payee_prof.full_name, ''),
        COALESCE(NULLIF(trim(COALESCE(payload->>'claimant_email','')),''), v_payee_prof.email),
        COALESCE(NULLIF(trim(COALESCE(payload->>'claimant_phone','')),''), v_payee_prof.phone),
        v_bank_name, v_bank_code, v_holder_name, v_acct,
        COALESCE(NULLIF(trim(COALESCE(payload->>'beneficiary_new_ic','')),''), v_payee_prof.beneficiary_new_ic),
        COALESCE(NULLIF(trim(COALESCE(payload->>'beneficiary_old_ic','')),''), v_payee_prof.beneficiary_old_ic),
        COALESCE(NULLIF(trim(COALESCE(payload->>'beneficiary_business_reg','')),''), v_payee_prof.beneficiary_business_reg),
        COALESCE(NULLIF(trim(COALESCE(payload->>'beneficiary_others','')),''), v_payee_prof.beneficiary_others),
        COALESCE(NULLIF(trim(COALESCE(payload->>'beneficiary_address','')),''), v_payee_prof.beneficiary_address),
        (payload->>'ministry_id')::uuid,
        (payload->>'claim_date')::date,
        trim(payload->>'purpose'),
        NULLIF(trim(COALESCE(payload->>'internal_reference','')),''),
        NULLIF(payload->>'request_key','')::uuid
      )
      RETURNING id INTO cid;
    ELSE
      UPDATE claims.claims SET
        submitted_by_user_id=COALESCE(c.submitted_by_user_id, uid),
        claimant_id=v_claimant_id,
        claimant_name=COALESCE(NULLIF(trim(COALESCE(payload->>'claimant_name','')),''), v_payee_prof.full_name, c.claimant_name),
        claimant_email=COALESCE(NULLIF(trim(COALESCE(payload->>'claimant_email','')),''), v_payee_prof.email),
        claimant_phone=COALESCE(NULLIF(trim(COALESCE(payload->>'claimant_phone','')),''), v_payee_prof.phone),
        bank_name=v_bank_name,
        bank_code=v_bank_code,
        bank_account_holder_name=v_holder_name,
        bank_account_number=v_acct,
        beneficiary_new_ic=COALESCE(NULLIF(trim(COALESCE(payload->>'beneficiary_new_ic','')),''), v_payee_prof.beneficiary_new_ic),
        beneficiary_old_ic=COALESCE(NULLIF(trim(COALESCE(payload->>'beneficiary_old_ic','')),''), v_payee_prof.beneficiary_old_ic),
        beneficiary_business_reg=COALESCE(NULLIF(trim(COALESCE(payload->>'beneficiary_business_reg','')),''), v_payee_prof.beneficiary_business_reg),
        beneficiary_others=COALESCE(NULLIF(trim(COALESCE(payload->>'beneficiary_others','')),''), v_payee_prof.beneficiary_others),
        beneficiary_address=COALESCE(NULLIF(trim(COALESCE(payload->>'beneficiary_address','')),''), v_payee_prof.beneficiary_address),
        ministry_id=(payload->>'ministry_id')::uuid,
        claim_date=(payload->>'claim_date')::date,
        purpose=trim(payload->>'purpose'),
        internal_reference=NULLIF(trim(COALESCE(payload->>'internal_reference','')),''),
        version=version+1,
        updated_at=now()
      WHERE id=cid;
    END IF;

    DELETE FROM claims.claim_attachments WHERE claim_id=cid;
    DELETE FROM claims.claim_expenses WHERE claim_id=cid;

    FOR item IN SELECT * FROM jsonb_array_elements(payload->'expenses') LOOP
      IF NULLIF(item->>'expense_category_id','') IS NOT NULL AND NOT EXISTS(SELECT 1 FROM claims.expense_categories WHERE id=(item->>'expense_category_id')::uuid AND is_active) THEN
        RAISE EXCEPTION 'Choose an active expense category';
      END IF;
      IF NULLIF(item->>'cost_centre_id','') IS NOT NULL AND NOT EXISTS(SELECT 1 FROM claims.cost_centres WHERE id=(item->>'cost_centre_id')::uuid AND is_active AND (ministry_id IS NULL OR ministry_id=(payload->>'ministry_id')::uuid)) THEN
        RAISE EXCEPTION 'Choose an active cost centre matching the ministry';
      END IF;
      IF action='submit_claim' AND ((item->>'amount')::numeric<=0 OR length(trim(COALESCE(item->>'description','')))=0 OR
        (COALESCE((config->>'require_vendor_name')::boolean,false) AND length(trim(COALESCE(item->>'vendor','')))=0)) THEN
        RAISE EXCEPTION 'Each receipt needs a description, positive amount, and required vendor';
      END IF;
      IF (item->>'amount')::numeric <> round((item->>'amount')::numeric,2) THEN
        RAISE EXCEPTION 'Amounts must have at most two decimal places';
      END IF;

      INSERT INTO claims.claim_expenses(
        claim_id, expense_date, expense_category_id, cost_centre_id, vendor, description, amount, sort_order
      )
      VALUES(
        cid, (item->>'expense_date')::date, NULLIF(item->>'expense_category_id','')::uuid,
        NULLIF(item->>'cost_centre_id','')::uuid, NULLIF(trim(COALESCE(item->>'vendor','')),''),
        trim(COALESCE(item->>'description','')), (item->>'amount')::numeric,
        COALESCE((item->>'sort_order')::integer, 0)
      )
      RETURNING id INTO row_id;

      IF action='submit_claim' AND COALESCE((config->>'require_receipt_for_all_expenses')::boolean,true) THEN
        IF (item->'attachment' IS NULL OR jsonb_typeof(item->'attachment') = 'null') AND NOT EXISTS (
          SELECT 1 FROM jsonb_array_elements(COALESCE(payload->'attachments','[]')) att
          WHERE att->>'temp_id' = item->>'temp_id' OR att->>'expense_temp_id' = item->>'temp_id' OR att->>'expense_id' = item->>'id'
        ) THEN
          RAISE EXCEPTION 'Receipt #%: Please upload the supporting receipt', COALESCE(item->>'sort_order','1');
        END IF;
      END IF;

      IF item ? 'attachment' AND item->'attachment' IS NOT NULL AND jsonb_typeof(item->'attachment') = 'object' THEN
        IF split_part(item->'attachment'->>'storage_path','/',1)<>uid::text OR NOT EXISTS(
          SELECT 1 FROM storage.objects o WHERE o.bucket_id='receipts' AND o.name=item->'attachment'->>'storage_path'
            AND (o.metadata->>'size')::bigint>0 AND (o.metadata->>'size')::bigint<=COALESCE((config->>'max_file_size_mb')::integer,10)*1048576
        ) THEN
          RAISE EXCEPTION 'Receipt file is missing, too large, or belongs to another account' USING ERRCODE='42501';
        END IF;

        INSERT INTO claims.claim_attachments(claim_id, expense_id, storage_path, original_filename, mime_type, file_size, file_category, uploaded_by)
        SELECT cid, row_id, o.name, item->'attachment'->>'original_filename', o.metadata->>'mimetype', (o.metadata->>'size')::bigint, COALESCE(item->'attachment'->>'file_category','RECEIPT'), uid
        FROM storage.objects o WHERE o.bucket_id='receipts' AND o.name=item->'attachment'->>'storage_path'
        ON CONFLICT (claim_id, storage_path) DO UPDATE SET expense_id = row_id;
      END IF;

      FOR entity IN SELECT * FROM jsonb_array_elements(COALESCE(payload->'attachments','[]'))
        WHERE value->>'temp_id' = item->>'temp_id' OR value->>'expense_temp_id' = item->>'temp_id' OR value->>'expense_id' = item->>'id' LOOP
        IF split_part(entity->>'storage_path','/',1)<>uid::text OR NOT EXISTS(
          SELECT 1 FROM storage.objects o WHERE o.bucket_id='receipts' AND o.name=entity->>'storage_path'
            AND (o.metadata->>'size')::bigint>0 AND (o.metadata->>'size')::bigint<=COALESCE((config->>'max_file_size_mb')::integer,10)*1048576
        ) THEN
          RAISE EXCEPTION 'Receipt file is missing, too large, or belongs to another account' USING ERRCODE='42501';
        END IF;

        INSERT INTO claims.claim_attachments(claim_id, expense_id, storage_path, original_filename, mime_type, file_size, file_category, uploaded_by)
        SELECT cid, row_id, o.name, entity->>'original_filename', o.metadata->>'mimetype', (o.metadata->>'size')::bigint, COALESCE(entity->>'file_category','RECEIPT'), uid
        FROM storage.objects o WHERE o.bucket_id='receipts' AND o.name=entity->>'storage_path'
        ON CONFLICT (claim_id, storage_path) DO UPDATE SET expense_id = row_id;
      END LOOP;
    END LOOP;

    SELECT COALESCE(SUM(amount), 0) INTO total FROM claims.claim_expenses WHERE claim_id=cid;
    UPDATE claims.claims SET total_amount=total WHERE id=cid;

    IF action='submit_claim' THEN
      UPDATE claims.claims SET claim_number=COALESCE(claim_number,claims.generate_claim_number()),declaration_accepted=true,
        declaration_timestamp=now(),submitted_at=COALESCE(submitted_at,now()),resubmitted_at=CASE WHEN previous_status='RETURNED_FOR_CLARIFICATION' THEN now() END,
        clarification_reason=NULL,rejection_reason=NULL,status='SUBMITTED',updated_at=now() WHERE id=cid;
      PERFORM claims_private.build_workflow(cid);
      INSERT INTO claims.approval_actions(claim_id,actor_id,actor_role,action,previous_status,new_status)
      SELECT cid,uid,'MINISTRY_LEADER',CASE WHEN previous_status='RETURNED_FOR_CLARIFICATION' THEN 'RESUBMIT' ELSE 'SUBMIT' END,previous_status,status FROM claims.claims WHERE id=cid;
      PERFORM claims_private.notify_claim(cid,'Claim submitted');
    END IF;
    RETURN jsonb_build_object('id',cid);
  END IF;

  IF action IN ('approve','return','reject','verify','pay','correct','comment') THEN
    SELECT * INTO c FROM claims.claims WHERE id=(payload->>'claim_id')::uuid FOR UPDATE;
    IF c.id IS NULL OR NOT claims_private.can_read_claim(c.id) THEN RAISE EXCEPTION 'Claim not accessible' USING ERRCODE='42501'; END IF;
    IF action<>'comment' AND (payload->>'version' IS NULL OR c.version<>(payload->>'version')::integer) THEN RAISE EXCEPTION 'This claim changed. Refresh it before continuing' USING ERRCODE='PT409'; END IF;
    previous_status=c.status;
    submitter=COALESCE(c.submitted_by_user_id, c.claimant_id);
    SELECT st.* INTO s FROM claims.claim_workflow_steps st JOIN claims.claim_workflows w ON w.id=st.workflow_id AND w.is_current
    WHERE st.claim_id=c.id AND st.status='IN_PROGRESS' FOR UPDATE OF st;

    IF action IN ('approve','return','reject') THEN
      IF submitter=uid OR c.claimant_id=uid THEN RAISE EXCEPTION 'You cannot approve your own submission' USING ERRCODE='42501'; END IF;
      IF s.id IS NULL OR c.status<>'PENDING_FINANCE_REVIEW' OR NOT (finance OR admin) THEN
        RAISE EXCEPTION 'Finance Officer or System Admin access is required for a claim awaiting finance review' USING ERRCODE='42501';
      END IF;
      IF action IN ('return','reject') AND length(trim(COALESCE(payload->>'reason','')))=0 THEN RAISE EXCEPTION 'A reason is required'; END IF;
      IF action='approve' THEN
        IF COALESCE((payload->>'auto_verify')::boolean, false) AND NOT EXISTS(
          SELECT 1 FROM claims.finance_reviews WHERE claim_id=c.id AND status='VERIFIED' AND created_at>=COALESCE(c.resubmitted_at,c.submitted_at)
        ) THEN
          INSERT INTO claims.finance_reviews(claim_id,reviewer_id,receipts_verified,category_verified,cost_centre_verified,status,notes)
          VALUES(c.id,uid,true,true,true,'VERIFIED',COALESCE(payload->>'reason','Receipts verified during approval'));
        END IF;
        IF s.approver_role='FINANCE_OFFICER' AND NOT EXISTS(SELECT 1 FROM claims.finance_reviews WHERE claim_id=c.id AND status='VERIFIED' AND created_at>=COALESCE(c.resubmitted_at,c.submitted_at)) THEN RAISE EXCEPTION 'Verify receipts and allocations before finance approval'; END IF;
        UPDATE claims.claim_workflow_steps SET status='COMPLETED',completed_at=now(),completed_by=uid,action_taken='APPROVE',comments=payload->>'reason' WHERE id=s.id;
        SELECT * INTO next_step FROM claims.claim_workflow_steps WHERE workflow_id=s.workflow_id AND status='PENDING' ORDER BY sequence LIMIT 1;
        IF next_step.id IS NULL THEN
          c.status='APPROVED_FOR_PAYMENT';
          c.reimbursement_status='ELIGIBLE';
          c.approved_at=now();
          c.approved_by=uid;
          v_bank_code := COALESCE(c.bank_code, claims_private.resolve_canonical_swift_code(c.bank_name));
          IF v_bank_code IS NOT NULL THEN
            SELECT bank_name INTO v_bank_name FROM claims.bank_directory WHERE swift_code = v_bank_code;
          ELSE
            v_bank_name := c.bank_name;
          END IF;
          c.bank_code := v_bank_code;
          c.bank_name := COALESCE(v_bank_name, c.bank_name);
          c.bank_account_holder_name := COALESCE(NULLIF(trim(c.bank_account_holder_name),''), c.claimant_name);
          c.approved_snapshot := jsonb_build_object(
            'approved_amount_cents', round(c.total_amount * 100)::bigint,
            'approved_amount', c.total_amount,
            'currency', COALESCE(c.currency, 'MYR'),
            'beneficiary_user_id', submitter,
            'bank_account_holder_name', c.bank_account_holder_name,
            'bank_name', c.bank_name,
            'bank_code', c.bank_code,
            'bank_account_number', c.bank_account_number,
            'beneficiary_new_ic', c.beneficiary_new_ic,
            'beneficiary_old_ic', c.beneficiary_old_ic,
            'beneficiary_business_reg', c.beneficiary_business_reg,
            'beneficiary_others', c.beneficiary_others,
            'beneficiary_address', c.beneficiary_address,
            'approved_at', now(),
            'approved_by', uid
          );
        ELSE
          UPDATE claims.claim_workflow_steps SET status='IN_PROGRESS',started_at=now() WHERE id=next_step.id;
          c.status=CASE next_step.approver_role WHEN 'FINANCE_OFFICER' THEN 'PENDING_FINANCE_REVIEW' WHEN 'FINAL_APPROVER' THEN 'PENDING_FINAL_APPROVAL' ELSE 'PENDING_MINISTRY_APPROVAL' END;
        END IF;
        action_code='APPROVE';
      ELSE
        UPDATE claims.claim_workflow_steps SET status=CASE WHEN action='return' THEN 'RETURNED' ELSE 'REJECTED' END,
          completed_at=now(),completed_by=uid,action_taken=upper(action),comments=payload->>'reason' WHERE id=s.id;
        c.status=CASE WHEN action='return' THEN 'RETURNED_FOR_CLARIFICATION' ELSE 'REJECTED' END;
        IF action='return' THEN c.clarification_reason=payload->>'reason'; c.returned_by=uid; c.returned_at=now();
        ELSE c.rejection_reason=payload->>'reason'; END IF;
        action_code=CASE WHEN action='return' THEN 'RETURN_FOR_CLARIFICATION' ELSE 'REJECT' END;
      END IF;
    ELSIF action='verify' THEN
      IF NOT (finance OR admin) OR c.status<>'PENDING_FINANCE_REVIEW' THEN RAISE EXCEPTION 'Finance verification is not allowed' USING ERRCODE='42501'; END IF;
      INSERT INTO claims.finance_reviews(claim_id,reviewer_id,receipts_verified,category_verified,cost_centre_verified,notes)
      VALUES(c.id,uid,true,true,true,payload->>'reason'); action_code='VERIFY';
    ELSIF action='pay' THEN
      IF NOT (finance OR admin) OR c.status<>'APPROVED_FOR_PAYMENT' THEN RAISE EXCEPTION 'Payment is not allowed' USING ERRCODE='42501'; END IF;
      IF c.active_batch_id IS NOT NULL THEN RAISE EXCEPTION 'This claim is reserved in a reimbursement batch. Reconcile payment through the batch.'; END IF;
      IF (payload->>'amount')::numeric IS DISTINCT FROM c.total_amount OR length(trim(COALESCE(payload->>'payment_reference','')))=0 THEN RAISE EXCEPTION 'Payment must match the approved total and include a reference'; END IF;
      INSERT INTO claims.payments(claim_id,amount,payment_date,payment_reference,payment_method,notes,processed_by)
      VALUES(c.id,c.total_amount,(payload->>'payment_date')::date,trim(payload->>'payment_reference'),payload->>'payment_method',payload->>'notes',uid);
      c.status='PAID'; c.reimbursement_status='PAID'; action_code='PAY';
    ELSIF action='correct' THEN
      IF NOT (finance OR admin) OR c.status='PAID' OR length(trim(COALESCE(payload->>'reason','')))=0 THEN RAISE EXCEPTION 'Correction not allowed or reason missing' USING ERRCODE='42501'; END IF;
      IF c.active_batch_id IS NOT NULL THEN RAISE EXCEPTION 'Cannot modify a claim while it is reserved in an active reimbursement batch'; END IF;
      v_bank_code := COALESCE(claims_private.resolve_canonical_swift_code(COALESCE(NULLIF(trim(payload->>'bank_code'),''), payload->>'bank_name')), c.bank_code);
      IF v_bank_code IS NOT NULL THEN
        SELECT bank_name INTO v_bank_name FROM claims.bank_directory WHERE swift_code = v_bank_code;
      ELSE
        v_bank_name := COALESCE(payload->>'bank_name', c.bank_name);
      END IF;
      v_acct := COALESCE(NULLIF(regexp_replace(trim(COALESCE(payload->>'bank_account_number','')), '[\s\-]', '', 'g'), ''), c.bank_account_number);
      v_holder_name := COALESCE(NULLIF(trim(COALESCE(payload->>'bank_account_holder_name','')),''), c.bank_account_holder_name, c.claimant_name);
      UPDATE claims.claims SET
        internal_reference=COALESCE(payload->>'internal_reference',internal_reference),
        bank_name=v_bank_name,
        bank_code=v_bank_code,
        bank_account_holder_name=v_holder_name,
        bank_account_number=v_acct,
        purpose=COALESCE(payload->>'purpose',purpose),
        approved_snapshot=CASE WHEN c.status='APPROVED_FOR_PAYMENT' THEN
          COALESCE(c.approved_snapshot, '{}'::jsonb) || jsonb_build_object(
            'bank_name', v_bank_name,
            'bank_code', v_bank_code,
            'bank_account_holder_name', v_holder_name,
            'bank_account_number', v_acct
          )
        ELSE c.approved_snapshot END
      WHERE id=c.id;
      action_code='ADMIN_OVERRIDE';
    ELSE
      IF length(trim(COALESCE(payload->>'content','')))=0 OR length(payload->>'content')>5000 THEN RAISE EXCEPTION 'Comment must contain 1 to 5000 characters'; END IF;
      IF payload->>'visibility'='FINANCE_INTERNAL' AND NOT (finance OR admin) THEN RAISE EXCEPTION 'Internal notes are restricted' USING ERRCODE='42501'; END IF;
      IF payload->>'visibility' NOT IN ('PUBLIC_WORKFLOW','FINANCE_INTERNAL') THEN RAISE EXCEPTION 'Invalid visibility'; END IF;
      INSERT INTO claims.claim_comments(claim_id,author_id,author_role,content,visibility) VALUES(c.id,uid,
        CASE WHEN admin THEN 'SYSTEM_ADMIN' WHEN finance THEN 'FINANCE_OFFICER' ELSE 'MINISTRY_LEADER' END,trim(payload->>'content'),payload->>'visibility');
      RETURN jsonb_build_object('id',c.id);
    END IF;
    UPDATE claims.claims SET
      status=c.status,
      reimbursement_status=c.reimbursement_status,
      bank_code=c.bank_code,
      bank_name=c.bank_name,
      bank_account_holder_name=c.bank_account_holder_name,
      approved_snapshot=c.approved_snapshot,
      approved_at=c.approved_at,
      approved_by=c.approved_by,
      clarification_reason=c.clarification_reason,
      rejection_reason=c.rejection_reason,
      returned_by=c.returned_by,
      returned_at=c.returned_at,
      version=version+1,
      updated_at=now(),
      current_step_sequence=COALESCE(next_step.sequence,current_step_sequence)
    WHERE id=c.id;
    INSERT INTO claims.approval_actions(claim_id,workflow_step_id,actor_id,actor_role,action,comment,previous_status,new_status)
    VALUES(c.id,s.id,uid,CASE WHEN admin THEN 'SYSTEM_ADMIN' WHEN finance THEN 'FINANCE_OFFICER' ELSE COALESCE(s.approver_role,'MINISTRY_LEADER') END,action_code,payload->>'reason',previous_status,c.status);
    PERFORM claims_private.notify_claim(c.id,'Claim updated');
    RETURN jsonb_build_object('id',c.id);
  END IF;

  -- ==========================================================================
  -- Bulk Reimbursement Batch Commands (Finance Officer / System Admin only)
  -- ==========================================================================
  IF action = 'finalize_reimbursement_batch' THEN
    IF NOT (finance OR admin) THEN
      RAISE EXCEPTION 'Finance Officer or System Admin access is required to create reimbursement batches' USING ERRCODE='42501';
    END IF;

    -- Idempotency check by request_key
    IF payload->>'request_key' IS NOT NULL THEN
      SELECT id INTO v_batch_id FROM claims.reimbursement_batches WHERE request_key = (payload->>'request_key')::uuid;
      IF v_batch_id IS NOT NULL THEN
        RETURN jsonb_build_object('id', v_batch_id);
      END IF;
    END IF;

    IF jsonb_typeof(payload->'claim_ids') IS DISTINCT FROM 'array' OR jsonb_array_length(payload->'claim_ids') = 0 THEN
      RAISE EXCEPTION 'Select at least one eligible approved claim to create a reimbursement batch';
    END IF;

    -- Global batch finalization lock to prevent concurrent double-reservation
    PERFORM pg_advisory_xact_lock(720001);
    IF payload->>'request_key' IS NOT NULL THEN SELECT id INTO v_batch_id FROM claims.reimbursement_batches WHERE request_key=(payload->>'request_key')::uuid;IF v_batch_id IS NOT NULL THEN RETURN jsonb_build_object('id',v_batch_id);END IF;END IF;

    SELECT array_agg(DISTINCT (val)::uuid) INTO v_claim_ids
    FROM jsonb_array_elements_text(payload->'claim_ids') val;

    v_claim_count := array_length(v_claim_ids, 1);

    -- Lock all selected claims in deterministic ID order and verify count
    IF (SELECT count(*) FROM (SELECT id FROM claims.claims WHERE id = ANY(v_claim_ids) ORDER BY id FOR UPDATE) locked) <> v_claim_count THEN
      RAISE EXCEPTION 'One or more selected claims could not be found' USING ERRCODE='PT409';
    END IF;

    -- Validate every selected claim atomically
    FOR c IN SELECT * FROM claims.claims WHERE id = ANY(v_claim_ids) ORDER BY id LOOP
      IF c.payee_payment_method <> 'BANK_TRANSFER' THEN RAISE EXCEPTION 'Bank Transfer and JomPAY batches must remain separate'; END IF;
      IF c.status <> 'APPROVED_FOR_PAYMENT' THEN
        RAISE EXCEPTION 'Claim % is no longer in APPROVED_FOR_PAYMENT state (current: %)', COALESCE(c.claim_number, c.id::text), c.status USING ERRCODE='PT409';
      END IF;
      IF c.active_batch_id IS NOT NULL OR COALESCE(c.reimbursement_status, 'ELIGIBLE') NOT IN ('ELIGIBLE', 'RELEASED', 'FAILED') THEN
        RAISE EXCEPTION 'Claim % is already reserved in another batch or settled', COALESCE(c.claim_number, c.id::text) USING ERRCODE='PT409';
      END IF;
      IF EXISTS (SELECT 1 FROM claims.payments p WHERE p.claim_id = c.id) THEN
        RAISE EXCEPTION 'Claim % already has a payment record', COALESCE(c.claim_number, c.id::text) USING ERRCODE='PT409';
      END IF;
      IF EXISTS (SELECT 1 FROM claims.reimbursement_instruction_claims ic WHERE ic.claim_id = c.id AND ic.is_active) THEN
        RAISE EXCEPTION 'Claim % is already linked to an active reimbursement instruction', COALESCE(c.claim_number, c.id::text) USING ERRCODE='PT409';
      END IF;
      IF c.total_amount <= 0 OR c.total_amount <> round(c.total_amount, 2) THEN
        RAISE EXCEPTION 'Claim % has an invalid total amount', COALESCE(c.claim_number, c.id::text);
      END IF;

      v_bank_code := COALESCE(
        c.approved_snapshot->>'bank_code',
        c.bank_code,
        claims_private.resolve_canonical_swift_code(COALESCE(c.approved_snapshot->>'bank_name', c.bank_name))
      );
      IF v_bank_code IS NULL OR NOT EXISTS (SELECT 1 FROM claims.bank_directory bd WHERE bd.swift_code = v_bank_code AND bd.is_active) THEN
        RAISE EXCEPTION 'Claim % has an missing or unsupported bank code', COALESCE(c.claim_number, c.id::text);
      END IF;

      v_acct := regexp_replace(trim(claims_private.decrypt_bank_account(COALESCE(c.approved_snapshot->>'bank_account_number', c.bank_account_number, ''))), '[\s\-]', '', 'g');
      IF v_acct !~ '^[0-9]{6,20}$' THEN
        RAISE EXCEPTION 'Claim % has an invalid bank account number', COALESCE(c.claim_number, c.id::text);
      END IF;

      v_holder_name := trim(COALESCE(NULLIF(trim(c.approved_snapshot->>'bank_account_holder_name'),''), NULLIF(trim(c.bank_account_holder_name),''), c.claimant_name, ''));
      IF v_holder_name = '' THEN
        RAISE EXCEPTION 'Claim % is missing the beneficiary legal name', COALESCE(c.claim_number, c.id::text);
      END IF;
    END LOOP;

    SELECT SUM(round(total_amount * 100)::bigint) INTO v_total_cents
    FROM claims.claims WHERE id = ANY(v_claim_ids);

    v_batch_num := 'HG-BATCH-' || to_char(current_date, 'YYYY') || '-' || lpad(nextval('claims.reimbursement_batch_seq')::text, 4, '0');
    v_digest := encode(extensions.digest((SELECT jsonb_agg(jsonb_build_object('id',id,'snapshot',approved_snapshot) ORDER BY id)::text FROM claims.claims WHERE id=ANY(v_claim_ids)), 'sha256'),'hex');

    INSERT INTO claims.reimbursement_batches (
      batch_number, status, template_version, claim_count, transfer_count,
      total_amount_cents, total_amount, content_digest_sha256, notes, request_key, created_by
    ) VALUES (
      v_batch_num, 'FINALIZED', 'SBP_BIFF8_V1', v_claim_count, 1,
      v_total_cents, round(v_total_cents::numeric / 100, 2), v_digest,
      NULLIF(trim(COALESCE(payload->>'notes', '')), ''),
      NULLIF(payload->>'request_key', '')::uuid,
      uid
    ) RETURNING id INTO v_batch_id;

    v_line_order := 0;

    -- Group by verified beneficiary user ID + exact banking destination + optional identity fields
    FOR v_group IN
      SELECT
        COALESCE(cl.claimant_id, cl.submitted_by_user_id) AS beneficiary_user_id,
        max(trim(COALESCE(NULLIF(trim(cl.approved_snapshot->>'bank_account_holder_name'),''), NULLIF(trim(cl.bank_account_holder_name),''), cl.claimant_name))) AS beneficiary_name,
        regexp_replace(trim(claims_private.decrypt_bank_account(COALESCE(cl.approved_snapshot->>'bank_account_number', cl.bank_account_number))), '[\s\-]', '', 'g') AS account_number,
        COALESCE(cl.approved_snapshot->>'bank_code', cl.bank_code, claims_private.resolve_canonical_swift_code(COALESCE(cl.approved_snapshot->>'bank_name', cl.bank_name))) AS bank_code,
        COALESCE(cl.approved_snapshot->>'beneficiary_new_ic', cl.beneficiary_new_ic, '') AS new_ic,
        COALESCE(cl.approved_snapshot->>'beneficiary_old_ic', cl.beneficiary_old_ic, '') AS old_ic,
        COALESCE(cl.approved_snapshot->>'beneficiary_business_reg', cl.beneficiary_business_reg, '') AS biz_reg,
        COALESCE(cl.approved_snapshot->>'beneficiary_others', cl.beneficiary_others, '') AS others,
        COALESCE(cl.approved_snapshot->>'beneficiary_address', cl.beneficiary_address, '') AS address,
        SUM(round(cl.total_amount * 100)::bigint) AS group_cents,
        COUNT(*) AS group_claim_count,
        array_agg(cl.id ORDER BY cl.created_at, cl.id) AS grouped_claim_ids
      FROM claims.claims cl
      WHERE cl.id = ANY(v_claim_ids)
      GROUP BY
        COALESCE(cl.claimant_id, cl.submitted_by_user_id),
        upper(regexp_replace(trim(COALESCE(NULLIF(trim(cl.approved_snapshot->>'bank_account_holder_name'),''), NULLIF(trim(cl.bank_account_holder_name),''), cl.claimant_name)), '\s+', ' ', 'g')),
        regexp_replace(trim(claims_private.decrypt_bank_account(COALESCE(cl.approved_snapshot->>'bank_account_number', cl.bank_account_number))), '[\s\-]', '', 'g'),
        COALESCE(cl.approved_snapshot->>'bank_code', cl.bank_code, claims_private.resolve_canonical_swift_code(COALESCE(cl.approved_snapshot->>'bank_name', cl.bank_name))),
        COALESCE(cl.approved_snapshot->>'beneficiary_new_ic', cl.beneficiary_new_ic, ''),
        COALESCE(cl.approved_snapshot->>'beneficiary_old_ic', cl.beneficiary_old_ic, ''),
        COALESCE(cl.approved_snapshot->>'beneficiary_business_reg', cl.beneficiary_business_reg, ''),
        COALESCE(cl.approved_snapshot->>'beneficiary_others', cl.beneficiary_others, ''),
        COALESCE(cl.approved_snapshot->>'beneficiary_address', cl.beneficiary_address, '')
      ORDER BY min(cl.created_at), min(cl.id::text)
    LOOP
      v_line_order := v_line_order + 1;
      v_pay_desc := claims_private.next_payment_description(EXTRACT(YEAR FROM CURRENT_DATE)::integer);
      SELECT bank_name INTO STRICT v_bank_name FROM claims.bank_directory WHERE swift_code = v_group.bank_code;

      INSERT INTO claims.reimbursement_batch_instructions (
        batch_id, line_order, payment_description, payment_reference,
        payment_mode, beneficiary_user_id, beneficiary_name, beneficiary_account_number,
        beneficiary_bank_name, beneficiary_bank_code,
        beneficiary_new_ic, beneficiary_old_ic, beneficiary_business_reg, beneficiary_others, beneficiary_address,
        amount_cents, amount, claim_count, status
      ) VALUES (
        v_batch_id, v_line_order, v_pay_desc, NULL,
        CASE WHEN v_group.bank_code = 'MFBBMYKL' THEN 'LIP' ELSE 'LGP' END,
        v_group.beneficiary_user_id, v_group.beneficiary_name, claims_private.encrypt_bank_account(v_group.account_number),
        v_bank_name, v_group.bank_code,
        NULLIF(v_group.new_ic, ''), NULLIF(v_group.old_ic, ''), NULLIF(v_group.biz_reg, ''), NULLIF(v_group.others, ''), NULLIF(v_group.address, ''),
        v_group.group_cents, round(v_group.group_cents::numeric / 100, 2), v_group.group_claim_count, 'RESERVED'
      ) RETURNING id INTO v_inst_id;

      INSERT INTO claims.reimbursement_instruction_claims (
        batch_id, instruction_id, claim_id, allocated_amount_cents, allocated_amount, is_active
      )
      SELECT
        v_batch_id, v_inst_id, cl.id, round(cl.total_amount * 100)::bigint, cl.total_amount, TRUE
      FROM claims.claims cl
      WHERE cl.id = ANY(v_group.grouped_claim_ids);

      UPDATE claims.claims
      SET
        reimbursement_status = 'RESERVED_IN_BATCH',
        active_batch_id = v_batch_id,
        active_instruction_id = v_inst_id,
        version = version + 1,
        updated_at = now()
      WHERE id = ANY(v_group.grouped_claim_ids);
    END LOOP;

    UPDATE claims.reimbursement_batches
    SET
      transfer_count = v_line_order,
      status = CASE WHEN COALESCE((payload->>'mark_exported')::boolean, false) THEN 'EXPORTED' ELSE status END,
      exported_at = CASE WHEN COALESCE((payload->>'mark_exported')::boolean, false) THEN now() ELSE exported_at END,
      exported_by = CASE WHEN COALESCE((payload->>'mark_exported')::boolean, false) THEN uid ELSE exported_by END,
      exported_filename = CASE WHEN COALESCE((payload->>'mark_exported')::boolean, false) THEN v_batch_num || '.xls' ELSE exported_filename END,
      updated_at = now()
    WHERE id = v_batch_id;

    IF COALESCE((payload->>'mark_exported')::boolean, false) THEN
      UPDATE claims.reimbursement_batch_instructions
      SET status = 'EXPORTED', updated_at = now()
      WHERE batch_id = v_batch_id;

      UPDATE claims.claims
      SET reimbursement_status = 'EXPORTED_PENDING_CONFIRMATION', updated_at = now()
      WHERE active_batch_id = v_batch_id;
    END IF;

    -- Verify invariant: SUM(instructions.amount_cents) == batch.total_amount_cents
    IF (SELECT COALESCE(SUM(amount_cents), 0) FROM claims.reimbursement_batch_instructions WHERE batch_id = v_batch_id) <> v_total_cents THEN
      RAISE EXCEPTION 'Batch total invariant violation during finalization';
    END IF;

    INSERT INTO claims.audit_logs (actor_id, action, entity_type, entity_id, after_data)
    VALUES (
      uid,
      'FINALIZE_REIMBURSEMENT_BATCH',
      'reimbursement_batches',
      v_batch_id::text,
      jsonb_build_object(
        'batch_number', v_batch_num,
        'claim_count', v_claim_count,
        'transfer_count', v_line_order,
        'total_amount_cents', v_total_cents
      )
    );

    RETURN jsonb_build_object('id', v_batch_id, 'batch_number', v_batch_num);
  END IF;

  IF action = 'record_batch_export' THEN
    IF NOT (finance OR admin) THEN RAISE EXCEPTION 'Finance access required' USING ERRCODE='42501'; END IF;
    SELECT * INTO v_batch FROM claims.reimbursement_batches WHERE id = (payload->>'batch_id')::uuid FOR UPDATE;
    IF v_batch.id IS NULL THEN RAISE EXCEPTION 'Batch not found'; END IF;
    IF v_batch.status = 'VOIDED' THEN RAISE EXCEPTION 'Cannot export a voided batch'; END IF;
    IF COALESCE(payload->>'file_hash_sha256','')!~'^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'Invalid export SHA-256';END IF;
    IF v_batch.exported_file_hash_sha256 IS NOT NULL AND v_batch.exported_file_hash_sha256<>payload->>'file_hash_sha256' THEN RAISE EXCEPTION 'Export differs from recorded frozen file';END IF;

    UPDATE claims.reimbursement_batches
    SET
      status = CASE WHEN status = 'FINALIZED' THEN 'EXPORTED' ELSE status END,
      exported_file_hash_sha256 = COALESCE(exported_file_hash_sha256, payload->>'file_hash_sha256'),
      exported_filename = COALESCE(exported_filename, payload->>'filename'),
      exported_at = COALESCE(exported_at, now()),
      exported_by = COALESCE(exported_by, uid),
      updated_at = now()
    WHERE id = v_batch.id;

    UPDATE claims.reimbursement_batch_instructions
    SET status = 'EXPORTED', updated_at = now()
    WHERE batch_id = v_batch.id AND status = 'RESERVED';

    UPDATE claims.claims
    SET reimbursement_status = 'EXPORTED_PENDING_CONFIRMATION', updated_at = now()
    WHERE active_batch_id = v_batch.id AND reimbursement_status = 'RESERVED_IN_BATCH';

    INSERT INTO claims.audit_logs (actor_id, action, entity_type, entity_id, after_data)
    VALUES (
      uid,
      'EXPORT_REIMBURSEMENT_BATCH_XLS',
      'reimbursement_batches',
      v_batch.id::text,
      jsonb_build_object('batch_number', v_batch.batch_number, 'file_hash_sha256', payload->>'file_hash_sha256')
    );

    RETURN jsonb_build_object('id', v_batch.id);
  END IF;

  IF action = 'record_batch_bank_upload' THEN
    IF NOT (finance OR admin) THEN RAISE EXCEPTION 'Finance access required' USING ERRCODE='42501'; END IF;
    SELECT * INTO v_batch FROM claims.reimbursement_batches WHERE id = (payload->>'batch_id')::uuid FOR UPDATE;
    IF v_batch.id IS NULL THEN RAISE EXCEPTION 'Batch not found'; END IF;
    IF v_batch.status IN ('VOIDED', 'SETTLED') THEN RAISE EXCEPTION 'Batch cannot be marked uploaded in its current state'; END IF;

    UPDATE claims.reimbursement_batches
    SET
      status = 'SUBMITTED_TO_BANK',
      bank_uploaded_at = now(),
      bank_upload_reference = NULLIF(trim(COALESCE(payload->>'bank_upload_reference', '')), ''),
      bank_uploaded_by = uid,
      updated_at = now()
    WHERE id = v_batch.id;

    UPDATE claims.reimbursement_batch_instructions
    SET status = 'SUBMITTED_TO_BANK', updated_at = now()
    WHERE batch_id = v_batch.id AND status IN ('RESERVED', 'EXPORTED');

    UPDATE claims.claims
    SET reimbursement_status = 'SUBMITTED_TO_BANK', updated_at = now()
    WHERE active_batch_id = v_batch.id AND reimbursement_status IN ('RESERVED_IN_BATCH', 'EXPORTED_PENDING_CONFIRMATION');

    INSERT INTO claims.audit_logs (actor_id, action, entity_type, entity_id, after_data)
    VALUES (
      uid,
      'SUBMIT_BATCH_TO_BANK',
      'reimbursement_batches',
      v_batch.id::text,
      jsonb_build_object('batch_number', v_batch.batch_number, 'bank_upload_reference', payload->>'bank_upload_reference')
    );

    RETURN jsonb_build_object('id', v_batch.id);
  END IF;

  IF action = 'reconcile_batch_instruction' THEN
    IF NOT (finance OR admin) THEN RAISE EXCEPTION 'Finance access required' USING ERRCODE='42501'; END IF;
    SELECT * INTO v_inst FROM claims.reimbursement_batch_instructions WHERE id = (payload->>'instruction_id')::uuid FOR UPDATE;
    IF v_inst.id IS NULL THEN RAISE EXCEPTION 'Payment instruction not found'; END IF;
    SELECT * INTO v_batch FROM claims.reimbursement_batches WHERE id = v_inst.batch_id FOR UPDATE;
    IF v_batch.status = 'VOIDED' THEN RAISE EXCEPTION 'Cannot reconcile an instruction in a voided batch'; END IF;
    IF v_inst.status IN ('PAID', 'VOIDED', 'FAILED') THEN RAISE EXCEPTION 'This payment instruction has already been finalized (%).', v_inst.status; END IF;

    IF payload->>'outcome' = 'PAID' THEN
      IF length(trim(COALESCE(payload->>'bank_reference', ''))) = 0 THEN
        RAISE EXCEPTION 'Bank confirmation / reference number is required to mark a transfer PAID';
      END IF;
      IF false THEN
        RAISE EXCEPTION 'Dual-control policy: you cannot confirm bank payout for your own reimbursement' USING ERRCODE='42501';
      END IF;

      UPDATE claims.reimbursement_batch_instructions
      SET
        status = 'PAID',
        bank_reference = trim(payload->>'bank_reference'),
        bank_acknowledged_at = now(),
        reconciled_by = uid,
        reconciled_at = now(),
        updated_at = now()
      WHERE id = v_inst.id;

      -- Record official payment for each linked claim and transition claim to PAID
      FOR c IN
        SELECT cl.* FROM claims.claims cl
        JOIN claims.reimbursement_instruction_claims ic ON ic.claim_id = cl.id
        WHERE ic.instruction_id = v_inst.id AND ic.is_active
        FOR UPDATE
      LOOP
        INSERT INTO claims.payments (
          claim_id, amount, payment_date, payment_reference, payment_method, notes, processed_by
        ) VALUES (
          c.id,
          c.total_amount,
          COALESCE(NULLIF(payload->>'payment_date', '')::date, CURRENT_DATE),
          trim(payload->>'bank_reference') || ' (' || v_inst.payment_description || ')',
          v_batch.payment_method,
          'Batch ' || v_batch.batch_number || ' / ' || v_inst.payment_description,
          uid
        );

        UPDATE claims.claims
        SET
          status = 'PAID',
          reimbursement_status = 'PAID',
          version = version + 1,
          updated_at = now()
        WHERE id = c.id;

        INSERT INTO claims.approval_actions (
          claim_id, actor_id, actor_role, action, comment, previous_status, new_status
        ) VALUES (
          c.id,
          uid,
          CASE WHEN admin THEN 'SYSTEM_ADMIN' ELSE 'FINANCE_OFFICER' END,
          'PAY',
          'Settled via Batch ' || v_batch.batch_number || ' (' || v_inst.payment_description || '), Ref: ' || trim(payload->>'bank_reference'),
          'APPROVED_FOR_PAYMENT',
          'PAID'
        );
      END LOOP;

    ELSIF payload->>'outcome' = 'FAILED' THEN
      IF length(trim(COALESCE(payload->>'failure_reason', ''))) = 0 THEN
        RAISE EXCEPTION 'A failure / rejection reason is required when marking a transfer FAILED';
      END IF;

      UPDATE claims.reimbursement_batch_instructions
      SET
        status = 'FAILED',
        failure_reason = trim(payload->>'failure_reason'),
        reconciled_by = uid,
        reconciled_at = now(),
        updated_at = now()
      WHERE id = v_inst.id;

      -- Release linked claims so they can be corrected and re-batched safely
      UPDATE claims.reimbursement_instruction_claims
      SET is_active = FALSE
      WHERE instruction_id = v_inst.id;

      UPDATE claims.claims
      SET
        reimbursement_status = 'FAILED',
        active_batch_id = NULL,
        active_instruction_id = NULL,
        version = version + 1,
        updated_at = now()
      WHERE id IN (SELECT claim_id FROM claims.reimbursement_instruction_claims WHERE instruction_id = v_inst.id);
    ELSE
      RAISE EXCEPTION 'Outcome must be PAID or FAILED';
    END IF;

    -- Recompute overall batch settlement status
    SELECT
      COUNT(*) FILTER (WHERE status NOT IN ('PAID', 'FAILED', 'VOIDED')),
      COUNT(*) FILTER (WHERE status = 'PAID'),
      COUNT(*) FILTER (WHERE status = 'FAILED')
    INTO v_unsettled_count, v_paid_count, v_failed_count
    FROM claims.reimbursement_batch_instructions
    WHERE batch_id = v_batch.id;

    UPDATE claims.reimbursement_batches
    SET
      status = CASE
        WHEN v_unsettled_count = 0 AND v_failed_count = 0 THEN 'SETTLED'
        WHEN v_unsettled_count = 0 AND v_paid_count = 0 THEN 'REJECTED'
        WHEN v_paid_count > 0 OR v_failed_count > 0 THEN 'PARTIALLY_SETTLED'
        ELSE status
      END,
      settled_at = CASE WHEN v_unsettled_count = 0 AND v_paid_count > 0 THEN now() ELSE settled_at END,
      updated_at = now()
    WHERE id = v_batch.id;

    INSERT INTO claims.audit_logs (actor_id, action, entity_type, entity_id, after_data)
    VALUES (
      uid,
      'RECONCILE_BATCH_INSTRUCTION',
      'reimbursement_batch_instructions',
      v_inst.id::text,
      jsonb_build_object(
        'batch_id', v_batch.id,
        'payment_description', v_inst.payment_description,
        'outcome', payload->>'outcome',
        'bank_reference', payload->>'bank_reference',
        'failure_reason', payload->>'failure_reason'
      )
    );

    RETURN jsonb_build_object('id', v_batch.id, 'instruction_id', v_inst.id);
  END IF;

  IF action = 'disburse_reimbursement_batch' THEN
    IF NOT (finance OR admin) THEN RAISE EXCEPTION 'Finance Officer or System Admin access is required' USING ERRCODE='42501'; END IF;
    SELECT * INTO v_batch FROM claims.reimbursement_batches WHERE id = (payload->>'batch_id')::uuid FOR UPDATE;
    IF v_batch.id IS NULL THEN RAISE EXCEPTION 'Batch not found'; END IF;
    IF v_batch.status = 'VOIDED' THEN RAISE EXCEPTION 'Cannot disburse a voided batch'; END IF;
    IF nullif(trim(payload->>'bank_reference'),'') IS NULL THEN RAISE EXCEPTION 'Payment completion requires a bank confirmation reference';END IF;
    IF v_batch.status = 'SETTLED' THEN
      RETURN jsonb_build_object('id', v_batch.id, 'status', (SELECT status FROM claims.reimbursement_batches WHERE id=v_batch.id));
    END IF;

    FOR v_inst IN
      SELECT * FROM claims.reimbursement_batch_instructions
      WHERE batch_id = v_batch.id AND status NOT IN ('PAID', 'VOIDED', 'FAILED')
      ORDER BY line_order
      FOR UPDATE
    LOOP
      UPDATE claims.reimbursement_batch_instructions
      SET
        status = 'PAID',
        bank_reference = COALESCE(NULLIF(trim(COALESCE(payload->>'bank_reference', '')), ''), v_inst.payment_description),
        bank_acknowledged_at = now(),
        reconciled_by = uid,
        reconciled_at = now(),
        updated_at = now()
      WHERE id = v_inst.id;

      FOR c IN
        SELECT cl.* FROM claims.claims cl
        JOIN claims.reimbursement_instruction_claims ic ON ic.claim_id = cl.id
        WHERE ic.instruction_id = v_inst.id AND ic.is_active
        FOR UPDATE
      LOOP
        IF c.status <> 'PAID' THEN
          INSERT INTO claims.payments (
            claim_id, amount, payment_date, payment_reference, payment_method, notes, processed_by
          ) VALUES (
            c.id,
            c.total_amount,
            COALESCE(NULLIF(payload->>'payment_date', '')::date, CURRENT_DATE),
            COALESCE(NULLIF(trim(COALESCE(payload->>'bank_reference', '')), ''), v_batch.batch_number) || ' (' || v_inst.payment_description || ')',
            v_batch.payment_method,
            'Processed via Batch ' || v_batch.batch_number || ' / ' || v_inst.payment_description,
            uid
          );

          UPDATE claims.claims
          SET
            status = 'PAID',
            reimbursement_status = 'PAID',
            version = version + 1,
            updated_at = now()
          WHERE id = c.id;

          INSERT INTO claims.approval_actions (
            claim_id, actor_id, actor_role, action, comment, previous_status, new_status
          ) VALUES (
            c.id,
            uid,
            CASE WHEN admin THEN 'SYSTEM_ADMIN' ELSE 'FINANCE_OFFICER' END,
            'PAY',
            'Disbursed via XLS Batch ' || v_batch.batch_number || ' (' || v_inst.payment_description || ')',
            'APPROVED_FOR_PAYMENT',
            'PAID'
          );

          PERFORM claims_private.notify_claim(c.id, 'Claim processed');
        END IF;
      END LOOP;
    END LOOP;

    UPDATE claims.reimbursement_batches
    SET
      status = CASE WHEN EXISTS(SELECT 1 FROM claims.reimbursement_batch_instructions WHERE batch_id=v_batch.id AND status='FAILED') THEN 'PARTIALLY_SETTLED' ELSE 'SETTLED' END,
      settled_at = now(),
      exported_at = COALESCE(exported_at, now()),
      exported_by = COALESCE(exported_by, uid),
      updated_at = now()
    WHERE id = v_batch.id;

    INSERT INTO claims.audit_logs (actor_id, action, entity_type, entity_id, after_data)
    VALUES (
      uid,
      'DISBURSE_REIMBURSEMENT_BATCH',
      'reimbursement_batches',
      v_batch.id::text,
      jsonb_build_object(
        'batch_number', v_batch.batch_number,
        'bank_reference', COALESCE(NULLIF(trim(COALESCE(payload->>'bank_reference', '')), ''), v_batch.batch_number)
      )
    );

    RETURN jsonb_build_object('id', v_batch.id, 'status', (SELECT status FROM claims.reimbursement_batches WHERE id=v_batch.id));
  END IF;

  IF action = 'void_reimbursement_batch' THEN
    IF NOT (finance OR admin) THEN RAISE EXCEPTION 'Finance access required' USING ERRCODE='42501'; END IF;
    SELECT * INTO v_batch FROM claims.reimbursement_batches WHERE id = (payload->>'batch_id')::uuid FOR UPDATE;
    IF v_batch.id IS NULL THEN RAISE EXCEPTION 'Batch not found'; END IF;
    IF v_batch.status IN ('SETTLED', 'VOIDED') THEN
      RAISE EXCEPTION 'Batch % cannot be voided because it is already %', v_batch.batch_number, v_batch.status;
    END IF;
    IF EXISTS (SELECT 1 FROM claims.reimbursement_batch_instructions WHERE batch_id = v_batch.id AND status = 'PAID') THEN
      RAISE EXCEPTION 'Cannot void a batch that already has PAID transfers. Reconcile remaining rows individually.';
    END IF;
    IF length(trim(COALESCE(payload->>'void_reason', ''))) = 0 THEN
      RAISE EXCEPTION 'Provide a reason (including bank rejection confirmation if already exported/uploaded) to void this batch';
    END IF;

    UPDATE claims.reimbursement_batches
    SET
      status = 'VOIDED',
      voided_at = now(),
      voided_by = uid,
      void_reason = trim(payload->>'void_reason'),
      updated_at = now()
    WHERE id = v_batch.id;

    UPDATE claims.reimbursement_batch_instructions
    SET status = 'VOIDED', failure_reason = trim(payload->>'void_reason'), updated_at = now()
    WHERE batch_id = v_batch.id AND status <> 'PAID';

    UPDATE claims.reimbursement_instruction_claims
    SET is_active = FALSE
    WHERE batch_id = v_batch.id;

    UPDATE claims.claims
    SET
      reimbursement_status = 'RELEASED',
      active_batch_id = NULL,
      active_instruction_id = NULL,
      version = version + 1,
      updated_at = now()
    WHERE active_batch_id = v_batch.id AND status = 'APPROVED_FOR_PAYMENT';

    INSERT INTO claims.audit_logs (actor_id, action, entity_type, entity_id, after_data)
    VALUES (
      uid,
      'VOID_REIMBURSEMENT_BATCH',
      'reimbursement_batches',
      v_batch.id::text,
      jsonb_build_object('batch_number', v_batch.batch_number, 'void_reason', trim(payload->>'void_reason'))
    );

    RETURN jsonb_build_object('id', v_batch.id);
  END IF;

  IF action='delete_claim' THEN
    SELECT * INTO c FROM claims.claims WHERE id=(payload->>'id')::uuid FOR UPDATE;
    IF c.id IS NULL OR c.status NOT IN ('DRAFT','CANCELLED') OR
      NOT (admin OR c.submitted_by_user_id=uid OR c.claimant_id=uid) THEN
      RAISE EXCEPTION 'Only draft or cancelled claims can be deleted by their owner or an administrator' USING ERRCODE='42501';
    END IF;
    DELETE FROM claims.claims WHERE id=c.id;
    RETURN jsonb_build_object('id',c.id);
  END IF;

  IF action='complete_onboarding' THEN
    IF length(trim(COALESCE(payload->>'full_name',''))) NOT BETWEEN 1 AND 150 THEN
      RAISE EXCEPTION 'Full name is required (maximum 150 characters)';
    END IF;
    v_bank_code := claims_private.resolve_canonical_swift_code(COALESCE(NULLIF(trim(payload->>'bank_code'),''), payload->>'bank_name'));
    IF v_bank_code IS NOT NULL THEN
      SELECT bank_name INTO v_bank_name FROM claims.bank_directory WHERE swift_code = v_bank_code;
    ELSE
      v_bank_name := NULLIF(trim(COALESCE(payload->>'bank_name','')),'');
    END IF;
    v_acct := NULLIF(regexp_replace(trim(COALESCE(payload->>'bank_account_number','')), '[\s\-]', '', 'g'), '');
    v_holder_name := COALESCE(NULLIF(trim(COALESCE(payload->>'bank_account_holder_name','')),''), trim(payload->>'full_name'));

    UPDATE claims.profiles SET
      full_name = trim(payload->>'full_name'),
      phone = NULLIF(trim(COALESCE(payload->>'phone','')),''),
      is_multi_user = CASE WHEN payload ? 'is_multi_user' THEN COALESCE((payload->>'is_multi_user')::boolean, false) ELSE is_multi_user END,
      bank_name = COALESCE(v_bank_name, bank_name),
      bank_code = COALESCE(v_bank_code, bank_code),
      bank_account_holder_name = COALESCE(v_holder_name, bank_account_holder_name),
      bank_account_number = COALESCE(v_acct, bank_account_number),
      beneficiary_new_ic = COALESCE(NULLIF(trim(COALESCE(payload->>'beneficiary_new_ic','')),''), beneficiary_new_ic),
      beneficiary_address = COALESCE(NULLIF(trim(COALESCE(payload->>'beneficiary_address','')),''), beneficiary_address),
      bank_updated_at = CASE WHEN v_bank_code IS NOT NULL OR v_acct IS NOT NULL THEN now() ELSE bank_updated_at END,
      onboarding_completed_at = now(),
      updated_at = now()
    WHERE id = uid;
    RETURN jsonb_build_object('id',uid);
  END IF;

  IF action = 'create_payee_profile' THEN
    IF length(trim(COALESCE(payload->>'full_name', ''))) NOT BETWEEN 1 AND 150 THEN
      RAISE EXCEPTION 'Claimant full name is required (maximum 150 characters)';
    END IF;
    v_bank_code := claims_private.resolve_canonical_swift_code(COALESCE(NULLIF(trim(payload->>'bank_code'), ''), payload->>'bank_name'));
    IF v_bank_code IS NULL THEN
      RAISE EXCEPTION 'Select a valid bank from the 31-bank Alliance Bank directory';
    END IF;
    SELECT bank_name INTO STRICT v_bank_name FROM claims.bank_directory WHERE swift_code = v_bank_code;
    v_acct := NULLIF(regexp_replace(trim(COALESCE(payload->>'bank_account_number', '')), '[\s\-]', '', 'g'), '');
    IF v_acct IS NULL OR v_acct !~ '^[A-Za-z0-9]{5,34}$' THEN
      RAISE EXCEPTION 'Enter a valid bank account / DuitNow ID number (5 to 34 alphanumeric characters)';
    END IF;
    v_holder_name := COALESCE(NULLIF(trim(COALESCE(payload->>'bank_account_holder_name', '')), ''), trim(payload->>'full_name'));

    IF NULLIF(trim(COALESCE(payload->>'id', '')), '') IS NOT NULL THEN
      row_id := (payload->>'id')::uuid;
      UPDATE claims.profiles SET
        full_name = trim(payload->>'full_name'),
        email = COALESCE(NULLIF(trim(COALESCE(payload->>'email', '')), ''), email),
        phone = COALESCE(NULLIF(trim(COALESCE(payload->>'phone', '')), ''), phone),
        ministry_id = COALESCE(NULLIF(trim(COALESCE(payload->>'ministry_id', '')), '')::uuid, ministry_id),
        bank_name = v_bank_name,
        bank_code = v_bank_code,
        bank_account_holder_name = v_holder_name,
        bank_account_number = v_acct,
        beneficiary_new_ic = COALESCE(NULLIF(trim(COALESCE(payload->>'beneficiary_new_ic', '')), ''), beneficiary_new_ic),
        beneficiary_address = COALESCE(NULLIF(trim(COALESCE(payload->>'beneficiary_address', '')), ''), beneficiary_address),
        bank_updated_at = now(),
        updated_at = now()
      WHERE id = row_id AND (id = uid OR COALESCE(is_payee_only, FALSE) = TRUE OR created_by_user_id = uid OR admin OR finance);
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Unable to update this bank profile' USING ERRCODE = '42501';
      END IF;
    ELSE
      INSERT INTO claims.profiles (
        email, full_name, phone, ministry_id, default_ministry_id,
        status, is_multi_user, is_payee_only, created_by_user_id,
        bank_name, bank_code, bank_account_holder_name, bank_account_number,
        beneficiary_new_ic, beneficiary_address, bank_updated_at, onboarding_completed_at
      ) VALUES (
        COALESCE(NULLIF(trim(COALESCE(payload->>'email', '')), ''), 'payee-' || substring(gen_random_uuid()::text, 1, 8) || '@harvestgen.org'),
        trim(payload->>'full_name'),
        NULLIF(trim(COALESCE(payload->>'phone', '')), ''),
        NULLIF(trim(COALESCE(payload->>'ministry_id', '')), '')::uuid,
        NULLIF(trim(COALESCE(payload->>'ministry_id', '')), '')::uuid,
        'ACTIVE', FALSE, TRUE, uid,
        v_bank_name, v_bank_code, v_holder_name, v_acct,
        NULLIF(trim(COALESCE(payload->>'beneficiary_new_ic', '')), ''),
        NULLIF(trim(COALESCE(payload->>'beneficiary_address', '')), ''),
        now(), now()
      ) RETURNING id INTO row_id;
    END IF;

    INSERT INTO claims.audit_logs (actor_id, action, entity_type, entity_id, after_data)
    VALUES (
      uid,
      'UPSERT_PAYEE_BANK_PROFILE',
      'profiles',
      row_id::text,
      jsonb_build_object('full_name', trim(payload->>'full_name'), 'bank_code', v_bank_code)
    );

    RETURN jsonb_build_object('id', row_id);
  END IF;

  IF action='profile' THEN
    row_id=(payload->>'id')::uuid; entity=payload->'data';
    IF row_id<>uid AND NOT admin THEN RAISE EXCEPTION 'Profile access denied' USING ERRCODE='42501'; END IF;
    IF admin THEN
      PERFORM pg_advisory_xact_lock(710001);
      IF EXISTS(SELECT 1 FROM claims.user_roles ur JOIN claims.roles r ON r.id=ur.role_id WHERE ur.user_id=row_id AND r.code='SYSTEM_ADMIN') AND
        ((entity ? 'roles' AND NOT (entity->'roles' ? 'SYSTEM_ADMIN')) OR COALESCE(entity->>'status','ACTIVE')<>'ACTIVE') AND
        (SELECT count(*) FROM claims.profiles p JOIN claims.user_roles ur ON ur.user_id=p.id JOIN claims.roles r ON r.id=ur.role_id WHERE p.status='ACTIVE' AND r.code='SYSTEM_ADMIN')<=1 THEN RAISE EXCEPTION 'Keep at least one active system administrator'; END IF;
      UPDATE claims.profiles SET full_name=COALESCE(entity->>'full_name',full_name),status=COALESCE(entity->>'status',status),
        ministry_id=CASE WHEN entity ? 'ministry_id' THEN NULLIF(entity->>'ministry_id','')::uuid ELSE ministry_id END WHERE id=row_id;
      IF entity ? 'roles' THEN
        IF EXISTS(SELECT 1 FROM jsonb_array_elements_text(entity->'roles') code WHERE NOT EXISTS(SELECT 1 FROM claims.roles r WHERE r.code=code)) THEN RAISE EXCEPTION 'Unknown role'; END IF;
        DELETE FROM claims.user_roles WHERE user_id=row_id;
        INSERT INTO claims.user_roles(user_id,role_id) SELECT row_id,id FROM claims.roles WHERE code IN (SELECT jsonb_array_elements_text(entity->'roles'));
      END IF;
    END IF;
    IF entity ? 'full_name' AND length(trim(COALESCE(entity->>'full_name',''))) NOT BETWEEN 1 AND 150 THEN
      RAISE EXCEPTION 'Full name is required (maximum 150 characters)';
    END IF;

    v_bank_code := claims_private.resolve_canonical_swift_code(COALESCE(NULLIF(trim(entity->>'bank_code'),''), entity->>'bank_name'));
    IF v_bank_code IS NOT NULL THEN
      SELECT bank_name INTO v_bank_name FROM claims.bank_directory WHERE swift_code = v_bank_code;
    ELSE
      v_bank_name := NULLIF(trim(COALESCE(entity->>'bank_name','')),'');
    END IF;

    UPDATE claims.profiles SET
      full_name=CASE WHEN entity ? 'full_name' THEN trim(entity->>'full_name') ELSE full_name END,
      phone=COALESCE(entity->>'phone',phone),
      is_multi_user=CASE WHEN entity ? 'is_multi_user' THEN COALESCE((entity->>'is_multi_user')::boolean, false) ELSE is_multi_user END,
      bank_name=CASE WHEN entity ? 'bank_name' OR entity ? 'bank_code' THEN v_bank_name ELSE bank_name END,
      bank_code=CASE WHEN entity ? 'bank_name' OR entity ? 'bank_code' THEN v_bank_code ELSE bank_code END,
      bank_account_holder_name=CASE WHEN entity ? 'bank_account_holder_name' THEN NULLIF(trim(entity->>'bank_account_holder_name'),'') ELSE bank_account_holder_name END,
      bank_account_number=CASE WHEN entity ? 'bank_account_number' THEN NULLIF(regexp_replace(trim(entity->>'bank_account_number'), '[\s\-]', '', 'g'),'') ELSE bank_account_number END,
      beneficiary_new_ic=CASE WHEN entity ? 'beneficiary_new_ic' THEN NULLIF(trim(entity->>'beneficiary_new_ic'),'') ELSE beneficiary_new_ic END,
      beneficiary_old_ic=CASE WHEN entity ? 'beneficiary_old_ic' THEN NULLIF(trim(entity->>'beneficiary_old_ic'),'') ELSE beneficiary_old_ic END,
      beneficiary_business_reg=CASE WHEN entity ? 'beneficiary_business_reg' THEN NULLIF(trim(entity->>'beneficiary_business_reg'),'') ELSE beneficiary_business_reg END,
      beneficiary_others=CASE WHEN entity ? 'beneficiary_others' THEN NULLIF(trim(entity->>'beneficiary_others'),'') ELSE beneficiary_others END,
      beneficiary_address=CASE WHEN entity ? 'beneficiary_address' THEN NULLIF(trim(entity->>'beneficiary_address'),'') ELSE beneficiary_address END,
      bank_updated_at=CASE WHEN entity ? 'bank_name' OR entity ? 'bank_code' OR entity ? 'bank_account_number' THEN now() ELSE bank_updated_at END,
      updated_at=now()
    WHERE id=row_id;
    RETURN jsonb_build_object('id',row_id);
  END IF;

  IF action='read_notifications' THEN
    UPDATE claims.notifications SET is_read=true WHERE user_id=uid AND (payload->>'id' IS NULL OR id=(payload->>'id')::uuid);
    RETURN '{}'::jsonb;
  END IF;
  IF NOT admin THEN RAISE EXCEPTION 'Administrator access required' USING ERRCODE='42501'; END IF;
  IF action='create_invitation' THEN
    IF payload->>'role_code' NOT IN ('MINISTRY_LEADER','FINANCE_OFFICER','SYSTEM_ADMIN') OR payload->>'role_code' IS NULL THEN
      RAISE EXCEPTION 'Choose a valid role';
    END IF;
    IF payload->>'token_hash' IS NULL OR payload->>'token_hash' !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'Invalid invitation token'; END IF;
    IF NOT COALESCE((payload->>'max_uses')::integer BETWEEN 1 AND 1000,false) OR
       NOT COALESCE((payload->>'expires_in_days')::integer BETWEEN 1 AND 90,false) THEN
      RAISE EXCEPTION 'Choose 1–1000 uses and an expiry of 1–90 days';
    END IF;
    IF payload->>'role_code'='MINISTRY_LEADER' AND NOT EXISTS (
      SELECT 1 FROM claims.ministries WHERE id=NULLIF(payload->>'ministry_id','')::uuid AND is_active
    ) THEN RAISE EXCEPTION 'Choose an active ministry for the Ministry Leader'; END IF;
    INSERT INTO claims.signup_invitations(token_hash,role_code,ministry_id,created_by,description,expires_at,max_uses,is_multi_user)
    VALUES(payload->>'token_hash',payload->>'role_code',CASE WHEN payload->>'role_code'='MINISTRY_LEADER' THEN (payload->>'ministry_id')::uuid END,
      uid,NULLIF(trim(payload->>'description'),''),now()+make_interval(days=>(payload->>'expires_in_days')::integer),(payload->>'max_uses')::integer,
      COALESCE((payload->>'is_multi_user')::boolean, false))
    RETURNING id INTO row_id;
    RETURN jsonb_build_object('id',row_id);
  END IF;
  IF action IN ('revoke_invitation','delete_invitation') THEN
    row_id=(payload->>'id')::uuid;
    IF action='revoke_invitation' THEN
      UPDATE claims.signup_invitations SET is_active=false WHERE id=row_id;
    ELSE
      DELETE FROM claims.signup_invitations WHERE id=row_id;
    END IF;
    IF NOT FOUND THEN RAISE EXCEPTION 'Invitation not found'; END IF;
    RETURN jsonb_build_object('id',row_id);
  END IF;
  IF action='settings' THEN
    IF jsonb_typeof(payload->'settings') IS DISTINCT FROM 'array' OR jsonb_array_length(payload->'settings')>10 THEN
      RAISE EXCEPTION 'Invalid settings'; END IF;
    FOR item IN SELECT * FROM jsonb_array_elements(payload->'settings') LOOP
      PERFORM claims_private.command('setting',item);
    END LOOP;
    RETURN '{}'::jsonb;
  END IF;
  IF action='setting' THEN
    IF payload->>'key' IS NULL OR payload->>'key' NOT IN ('claim_numbering','approval_thresholds','organization_profile','notification_settings','claim_form_config') OR jsonb_typeof(payload->'value') IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Invalid setting'; END IF;
    IF payload->>'key'='approval_thresholds' AND NOT COALESCE((payload->'value'->>'final_approval_threshold')::numeric BETWEEN 0 AND 999999999,false) THEN RAISE EXCEPTION 'Invalid approval threshold'; END IF;
    IF payload->>'key'='claim_numbering' AND (length(trim(COALESCE(payload->'value'->>'prefix',''))) NOT BETWEEN 1 AND 20 OR
      NOT COALESCE((payload->'value'->>'digits')::integer BETWEEN 4 AND 8,false)) THEN RAISE EXCEPTION 'Use a prefix of 1–20 characters and 4–8 sequence digits'; END IF;
    IF payload->>'key'='claim_form_config' AND (NOT COALESCE((payload->'value'->>'max_file_size_mb')::integer BETWEEN 1 AND 50,false) OR
      NOT COALESCE((payload->'value'->>'max_attachment_count')::integer BETWEEN 1 AND 30,false)) THEN RAISE EXCEPTION 'Choose a file limit of 1–50 MB and 1–30 attachments'; END IF;
    INSERT INTO claims.system_settings(key,value,updated_by) VALUES(payload->>'key',payload->'value',uid)
    ON CONFLICT (key) DO UPDATE SET value=payload->'value',updated_by=uid,updated_at=now();
    RETURN '{}'::jsonb;
  END IF;
  IF action='master_delete' THEN
    table_name=payload->>'table'; row_id=(payload->>'id')::uuid;
    IF table_name='approval_rules' THEN DELETE FROM claims.approval_rules WHERE id=row_id;
    ELSIF table_name IN ('ministries','expense_categories','cost_centres') THEN
      BEGIN
        EXECUTE format('DELETE FROM claims.%I WHERE id=$1',table_name) USING row_id;
      EXCEPTION WHEN foreign_key_violation THEN
        EXECUTE format('UPDATE claims.%I SET is_active=false WHERE id=$1',table_name) USING row_id;
      END;
    ELSE RAISE EXCEPTION 'Table not supported'; END IF;
    RETURN jsonb_build_object('id',row_id);
  END IF;
  IF action='master_save' THEN
    table_name=payload->>'table'; entity=payload->'data'; row_id=(payload->>'id')::uuid;
    IF table_name NOT IN ('ministries','expense_categories','cost_centres','approval_rules') THEN RAISE EXCEPTION 'Table not supported'; END IF;
    IF row_id IS NOT NULL THEN
      EXECUTE format('SELECT to_jsonb(t) FROM claims.%I t WHERE id=$1 FOR UPDATE',table_name) INTO entity USING row_id;
      IF entity IS NULL THEN RAISE EXCEPTION 'Record not found'; END IF;
      entity=entity || (payload->'data');
    END IF;
    IF row_id IS NULL THEN
      IF table_name='ministries' THEN
        INSERT INTO claims.ministries(code,name,description,leader_id,is_active) VALUES(entity->>'code',entity->>'name',entity->>'description',NULLIF(entity->>'leader_id','')::uuid,COALESCE((entity->>'is_active')::boolean,true)) RETURNING id INTO row_id;
      ELSIF table_name='expense_categories' THEN
        INSERT INTO claims.expense_categories(code,name,description,display_order,is_active) VALUES(entity->>'code',entity->>'name',entity->>'description',COALESCE((entity->>'display_order')::integer,0),COALESCE((entity->>'is_active')::boolean,true)) RETURNING id INTO row_id;
      ELSIF table_name='cost_centres' THEN
        INSERT INTO claims.cost_centres(code,name,description,ministry_id,is_active,display_order) VALUES(entity->>'code',entity->>'name',entity->>'description',NULLIF(entity->>'ministry_id','')::uuid,COALESCE((entity->>'is_active')::boolean,true),COALESCE((entity->>'display_order')::integer,0)) RETURNING id INTO row_id;
      ELSE
        INSERT INTO claims.approval_rules(name,description,ministry_id,expense_category_id,min_amount,max_amount,sequence,approver_role,approver_user_id,is_active,priority)
        VALUES(entity->>'name',entity->>'description',NULLIF(entity->>'ministry_id','')::uuid,NULLIF(entity->>'expense_category_id','')::uuid,
          (entity->>'min_amount')::numeric,NULLIF(entity->>'max_amount','')::numeric,(entity->>'sequence')::integer,entity->>'approver_role',NULLIF(entity->>'approver_user_id','')::uuid,COALESCE((entity->>'is_active')::boolean,true),COALESCE((entity->>'priority')::integer,100))
        RETURNING id INTO row_id;
      END IF;
    ELSE
      IF table_name='ministries' THEN
        UPDATE claims.ministries SET code=entity->>'code',name=entity->>'name',description=entity->>'description',leader_id=NULLIF(entity->>'leader_id','')::uuid,is_active=(entity->>'is_active')::boolean,updated_at=now() WHERE id=row_id;
      ELSIF table_name='expense_categories' THEN
        UPDATE claims.expense_categories SET code=entity->>'code',name=entity->>'name',description=entity->>'description',display_order=(entity->>'display_order')::integer,is_active=(entity->>'is_active')::boolean,updated_at=now() WHERE id=row_id;
      ELSIF table_name='cost_centres' THEN
        UPDATE claims.cost_centres SET display_order=COALESCE((entity->>'display_order')::integer,0),code=entity->>'code',name=entity->>'name',description=entity->>'description',ministry_id=NULLIF(entity->>'ministry_id','')::uuid,is_active=(entity->>'is_active')::boolean,updated_at=now() WHERE id=row_id;
      ELSE
        UPDATE claims.approval_rules SET name=entity->>'name',description=entity->>'description',ministry_id=NULLIF(entity->>'ministry_id','')::uuid,
          expense_category_id=NULLIF(entity->>'expense_category_id','')::uuid,min_amount=(entity->>'min_amount')::numeric,max_amount=NULLIF(entity->>'max_amount','')::numeric,
          sequence=(entity->>'sequence')::integer,approver_role=entity->>'approver_role',approver_user_id=NULLIF(entity->>'approver_user_id','')::uuid,
          is_active=(entity->>'is_active')::boolean,priority=(entity->>'priority')::integer,updated_at=now() WHERE id=row_id;
      END IF;
    END IF;
  END IF;
  IF action<>'master_save' THEN RAISE EXCEPTION 'Unknown workspace action'; END IF;
  RETURN jsonb_build_object('id',row_id);
END $function$;

-- command_before_jompay_b1: drop unused result, acct, field; type the '{}' return as jsonb.
CREATE OR REPLACE FUNCTION claims_private.command_before_jompay_b1(action text, payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
DECLARE uid uuid=auth.uid();finance boolean;cid uuid;entity jsonb;target uuid;item jsonb;p claims.profiles;bank text;
BEGIN
 IF NOT claims_private.active_user() THEN RAISE EXCEPTION 'Active account required' USING ERRCODE='42501'; END IF;
 finance=claims_private.has_role('FINANCE');
 IF action='delete_claim' THEN
 SELECT id INTO cid FROM claims.claims WHERE id=(payload->>'id')::uuid AND status IN ('DRAFT','CANCELLED') AND (COALESCE(submitted_by_user_id,claimant_id)=uid OR finance) FOR UPDATE;
 IF cid IS NULL THEN RAISE EXCEPTION 'Only your own Draft may be deleted' USING ERRCODE='42501';END IF;
 IF EXISTS(SELECT 1 FROM claims.recurring_billing_periods WHERE claim_id=cid) THEN RAISE EXCEPTION 'Recurring bill history is retained. Deactivate the schedule to stop future bills.';END IF;
 DELETE FROM claims.claims WHERE id=cid;RETURN jsonb_build_object('id',cid);END IF;
 IF action IN ('save_draft','submit_claim') THEN RETURN claims_private.save_claim_v2(action,payload); END IF;
 IF action='attach_receipt' THEN
 SELECT id INTO cid FROM claims.claims WHERE id=(payload->>'claim_id')::uuid AND submitted_by_user_id=uid AND status IN ('DRAFT','RETURNED_FOR_CLARIFICATION','PENDING_MINISTRY_APPROVAL','PENDING_FINANCE_REVIEW') FOR UPDATE;
 IF cid IS NULL THEN RAISE EXCEPTION 'The receipt could not be attached. Ask Finance to return the claim if it has already been approved.' USING ERRCODE='42501';END IF;
 PERFORM claims_private.attach_claim_file(cid,NULL,payload->'attachment');
 UPDATE claims.claims SET version=version+1 WHERE id=cid;
 RETURN jsonb_build_object('id',cid);END IF;
 IF action='duplicate_claim' THEN RETURN claims_private.duplicate_claim_v2(payload);END IF;
 IF action IN ('approve','return','reject','verify','correct') THEN RETURN claims_private.review_claim_v2(action,payload); END IF;
 IF action='create_payee_profile' THEN RETURN claims_private.save_payee_v2(payload); END IF;
 IF action='verify_claim_payment' THEN
 IF NOT finance THEN RAISE EXCEPTION 'Finance required' USING ERRCODE='42501'; END IF;
 SELECT id INTO cid FROM claims.claims WHERE id=(payload->>'claim_id')::uuid AND version=(payload->>'version')::integer FOR UPDATE;
 IF cid IS NULL THEN RAISE EXCEPTION 'Claim changed. Refresh first.' USING ERRCODE='PT409';END IF;
 UPDATE claims.claims SET payment_details_verified_at=now(),payment_details_verified_by=uid,version=version+1 WHERE id=cid;
 INSERT INTO claims.audit_logs(actor_id,action,entity_type,entity_id) VALUES(uid,'VERIFY_CLAIM_PAYMENT_DETAILS','claims',cid::text);
 RETURN jsonb_build_object('id',cid);END IF;
 IF action='verify_payee' THEN
 IF NOT finance THEN RAISE EXCEPTION 'Finance required' USING ERRCODE='42501'; END IF;
 SELECT * INTO p FROM claims.profiles WHERE id=(payload->>'id')::uuid FOR UPDATE;
 IF p.id IS NULL THEN RAISE EXCEPTION 'Payee not found'; END IF;
 IF p.payment_revision IS DISTINCT FROM (payload->>'payment_revision')::integer THEN RAISE EXCEPTION 'Payment details changed. Refresh and review again.' USING ERRCODE='PT409'; END IF;
 UPDATE claims.profiles SET verified_payment_revision=payment_revision,payment_verified_at=now(),payment_verified_by=uid WHERE id=p.id;
 INSERT INTO claims.audit_logs(actor_id,action,entity_type,entity_id,after_data) VALUES(uid,'VERIFY_PAYMENT_DETAILS','profiles',p.id::text,jsonb_build_object('revision',p.payment_revision));
 RETURN jsonb_build_object('id',p.id); END IF;
 IF action='payment_detail_history' THEN
 IF NOT finance THEN RAISE EXCEPTION 'Finance required' USING ERRCODE='42501'; END IF;
 RETURN jsonb_build_object('changes',COALESCE((SELECT jsonb_agg(to_jsonb(x) ORDER BY created_at DESC) FROM claims_private.payment_detail_changes x WHERE payee_id=(payload->>'id')::uuid),'[]')); END IF;
 IF action='profile' THEN
 target=(payload->>'id')::uuid;entity=payload->'data';
 IF target<>uid AND NOT finance THEN RAISE EXCEPTION 'Profile access denied' USING ERRCODE='42501'; END IF;
 SELECT * INTO p FROM claims.profiles WHERE id=target FOR UPDATE;
 IF p.id IS NULL THEN RAISE EXCEPTION 'Profile missing'; END IF;
 IF NOT finance AND (entity?'roles' OR entity?'status' OR entity?'payment_method' OR EXISTS(SELECT 1 FROM jsonb_object_keys(entity) k WHERE k LIKE 'jompay_%')) THEN RAISE EXCEPTION 'Finance required for role or JomPAY changes' USING ERRCODE='42501'; END IF;
 IF entity?'roles' THEN
 IF jsonb_typeof(entity->'roles') IS DISTINCT FROM 'array' OR EXISTS(SELECT 1 FROM jsonb_array_elements_text(entity->'roles') r WHERE r NOT IN ('TEAM_LEAD','FINANCE')) THEN RAISE EXCEPTION 'Only TEAM_LEAD and FINANCE can be assigned'; END IF;
 PERFORM pg_advisory_xact_lock(710001);
 IF EXISTS(SELECT 1 FROM claims.user_roles ur JOIN claims.roles r ON r.id=ur.role_id WHERE ur.user_id=target AND r.code='FINANCE') AND NOT(entity->'roles'?'FINANCE') AND (SELECT count(*) FROM claims.profiles pr JOIN claims.user_roles ur ON ur.user_id=pr.id JOIN claims.roles r ON r.id=ur.role_id WHERE pr.status='ACTIVE' AND r.code='FINANCE')<=1 THEN RAISE EXCEPTION 'Keep at least one active Finance user'; END IF;
 DELETE FROM claims.user_roles WHERE user_id=target;
 INSERT INTO claims.user_roles(user_id,role_id) SELECT target,id FROM claims.roles WHERE code IN (SELECT jsonb_array_elements_text(entity->'roles'));
 END IF;
 IF COALESCE(entity->>'status','ACTIVE')<>'ACTIVE' AND EXISTS(SELECT 1 FROM claims.user_roles ur JOIN claims.roles r ON r.id=ur.role_id WHERE ur.user_id=target AND r.code='FINANCE') AND (SELECT count(*) FROM claims.profiles pr JOIN claims.user_roles ur ON ur.user_id=pr.id JOIN claims.roles r ON r.id=ur.role_id WHERE pr.status='ACTIVE' AND r.code='FINANCE')<=1 THEN RAISE EXCEPTION 'Keep at least one active Finance user'; END IF;
 bank=claims_private.resolve_canonical_swift_code(COALESCE(entity->>'bank_code',entity->>'bank_name'));
 UPDATE claims.profiles SET full_name=COALESCE(nullif(trim(entity->>'full_name'),''),full_name),phone=COALESCE(entity->>'phone',phone),status=CASE WHEN finance THEN COALESCE(entity->>'status',status) ELSE status END,
 bank_code=CASE WHEN entity?'bank_code' OR entity?'bank_name' THEN bank ELSE bank_code END,bank_name=CASE WHEN entity?'bank_code' OR entity?'bank_name' THEN (SELECT bank_name FROM claims.bank_directory WHERE swift_code=bank) ELSE bank_name END,
 bank_account_holder_name=CASE WHEN entity?'bank_account_holder_name' THEN nullif(trim(entity->>'bank_account_holder_name'),'') ELSE bank_account_holder_name END,
 bank_account_number=CASE WHEN entity?'bank_account_number' THEN claims_private.encrypt_bank_account(entity->>'bank_account_number') ELSE bank_account_number END,updated_at=now() WHERE id=target;
 IF EXISTS(SELECT 1 FROM claims.ministries m WHERE (m.require_team_lead_approval OR EXISTS(SELECT 1 FROM claims.claims cl WHERE cl.ministry_id=m.id AND cl.status='PENDING_MINISTRY_APPROVAL')) AND NOT EXISTS(SELECT 1 FROM claims.ministry_team_leads t JOIN claims.profiles pr ON pr.id=t.user_id JOIN claims.user_roles ur ON ur.user_id=pr.id JOIN claims.roles r ON r.id=ur.role_id AND r.code='TEAM_LEAD' WHERE t.ministry_id=m.id AND pr.status='ACTIVE')) THEN RAISE EXCEPTION 'Keep an active Team Lead assigned while team approval is enabled';END IF;
 RETURN jsonb_build_object('id',target);
 END IF;
 IF action='finalize_jompay_batch' THEN RETURN claims_private.finalize_jompay_v2(payload);END IF;
 IF action IN ('run_recurring_payments','save_recurring_payment','deactivate_recurring_payment') THEN
 IF NOT finance THEN RAISE EXCEPTION 'Finance required' USING ERRCODE='42501'; END IF;
 IF action='run_recurring_payments' THEN RETURN claims_private.run_recurring_payments();END IF;
 IF action='deactivate_recurring_payment' THEN UPDATE claims.recurring_payments SET is_active=false,updated_at=now() WHERE id=(payload->>'id')::uuid;RETURN jsonb_build_object('id',payload->>'id'); END IF;
 IF payload->>'amount_mode'='FIXED' AND ((payload->>'fixed_amount')::numeric<=0 OR (payload->>'fixed_amount')::numeric<>round((payload->>'fixed_amount')::numeric,2)) THEN RAISE EXCEPTION 'Fixed amounts need a positive value with at most two decimal places';END IF;
 SELECT * INTO p FROM claims.profiles WHERE id=(payload->>'payee_id')::uuid AND is_payee_only AND status='ACTIVE' AND payment_method='JOMPAY';
 IF p.id IS NULL OR lower(trim(p.full_name))<>lower(trim(payload->>'utility')) THEN RAISE EXCEPTION 'Choose the matching JomPAY utility payee'; END IF;
 IF NOT EXISTS(SELECT 1 FROM claims.ministries WHERE id=(payload->>'ministry_id')::uuid AND is_active) THEN RAISE EXCEPTION 'Choose an active Team'; END IF;
 IF nullif(payload->>'expense_category_id','') IS NOT NULL AND NOT EXISTS(SELECT 1 FROM claims.expense_categories WHERE id=(payload->>'expense_category_id')::uuid AND is_active) THEN RAISE EXCEPTION 'Choose an active classification';END IF;
 target=COALESCE(nullif(payload->>'id','')::uuid,gen_random_uuid());
 INSERT INTO claims.recurring_payments(id,utility,payee_id,ministry_id,expense_category_id,amount_mode,fixed_amount,due_day,start_date,end_date,is_active,owner_id)
 VALUES(target,payload->>'utility',p.id,(payload->>'ministry_id')::uuid,COALESCE(nullif(payload->>'expense_category_id','')::uuid,(SELECT id FROM claims.expense_categories WHERE code='V2_UTILITIES')),payload->>'amount_mode',nullif(payload->>'fixed_amount','')::numeric,(payload->>'due_day')::integer,(payload->>'start_date')::date,nullif(payload->>'end_date','')::date,COALESCE((payload->>'is_active')::boolean,true),uid)
 ON CONFLICT(id) DO UPDATE SET utility=excluded.utility,payee_id=excluded.payee_id,ministry_id=excluded.ministry_id,expense_category_id=excluded.expense_category_id,amount_mode=excluded.amount_mode,fixed_amount=excluded.fixed_amount,due_day=excluded.due_day,start_date=excluded.start_date,end_date=excluded.end_date,is_active=excluded.is_active,updated_at=now();
 RETURN jsonb_build_object('id',target); END IF;
 IF action='set_ministry_budget' THEN
 IF NOT finance THEN RAISE EXCEPTION 'Finance required' USING ERRCODE='42501';END IF;
 IF NOT COALESCE((payload->>'year')::integer BETWEEN 2020 AND 2100,false) OR (payload->>'amount')::numeric<0 OR (payload->>'amount')::numeric<>round((payload->>'amount')::numeric,2) THEN RAISE EXCEPTION 'Enter a valid budget year and amount';END IF;
 INSERT INTO claims.ministry_budgets(ministry_id,year,amount,notes,created_by) VALUES((payload->>'ministry_id')::uuid,(payload->>'year')::integer,(payload->>'amount')::numeric,payload->>'notes',uid)
 ON CONFLICT(ministry_id,year) DO UPDATE SET amount=excluded.amount,notes=excluded.notes,updated_at=now() RETURNING id INTO target;
 RETURN jsonb_build_object('id',target);END IF;
 IF action='set_ministry_team_leads' THEN
 IF NOT finance THEN RAISE EXCEPTION 'Finance required' USING ERRCODE='42501'; END IF;
 target=(payload->>'ministry_id')::uuid;
 IF jsonb_typeof(payload->'user_ids') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Choose Team Leads'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements_text(payload->'user_ids') u WHERE NOT EXISTS(SELECT 1 FROM claims.profiles WHERE id=u::uuid AND status='ACTIVE' AND NOT is_payee_only)) THEN RAISE EXCEPTION 'Choose active users'; END IF;
 IF ((SELECT require_team_lead_approval FROM claims.ministries WHERE id=target) OR EXISTS(SELECT 1 FROM claims.claims WHERE ministry_id=target AND status='PENDING_MINISTRY_APPROVAL')) AND jsonb_array_length(payload->'user_ids')=0 THEN RAISE EXCEPTION 'Disable Team Lead approval before removing the last Team Lead'; END IF;
 DELETE FROM claims.ministry_team_leads WHERE ministry_id=target;
 INSERT INTO claims.ministry_team_leads(ministry_id,user_id) SELECT target,value::uuid FROM jsonb_array_elements_text(payload->'user_ids');
 INSERT INTO claims.user_roles(user_id,role_id) SELECT value::uuid,(SELECT id FROM claims.roles WHERE code='TEAM_LEAD') FROM jsonb_array_elements_text(payload->'user_ids') ON CONFLICT DO NOTHING;
 RETURN jsonb_build_object('id',target);END IF;
 IF action IN ('master_save','master_delete') AND payload->>'table'='claim_dropdown_values' THEN
 IF NOT finance THEN RAISE EXCEPTION 'Finance required' USING ERRCODE='42501'; END IF;
 target=COALESCE(nullif(payload->>'id','')::uuid,gen_random_uuid());entity=payload->'data';
 IF action='master_delete' THEN UPDATE claims.claim_dropdown_values SET is_active=false,updated_at=now() WHERE id=target;
 ELSE
 IF EXISTS(SELECT 1 FROM claims.claim_dropdown_values v WHERE v.kind=entity->>'kind' AND lower(trim(v.name))=lower(trim(entity->>'name')) AND v.id<>target) THEN RAISE EXCEPTION 'This name already exists in the list';END IF;
 INSERT INTO claims.claim_dropdown_values(id,kind,name,is_active,created_by) VALUES(target,entity->>'kind',trim(entity->>'name'),COALESCE((entity->>'is_active')::boolean,true),uid)
 ON CONFLICT(id) DO UPDATE SET name=excluded.name,is_active=excluded.is_active,updated_at=now();END IF;
 RETURN jsonb_build_object('id',target);END IF;
 IF action='master_save' AND payload->>'table'='ministries' THEN
 IF NOT finance THEN RAISE EXCEPTION 'Finance required' USING ERRCODE='42501'; END IF;
 entity=payload->'data';target=COALESCE(nullif(payload->>'id','')::uuid,gen_random_uuid());
 IF COALESCE((entity->>'require_team_lead_approval')::boolean,false) AND NOT EXISTS(SELECT 1 FROM claims.ministry_team_leads t JOIN claims.profiles p ON p.id=t.user_id JOIN claims.user_roles ur ON ur.user_id=p.id JOIN claims.roles r ON r.id=ur.role_id AND r.code='TEAM_LEAD' WHERE t.ministry_id=target AND p.status='ACTIVE') THEN RAISE EXCEPTION 'Assign an active Team Lead before enabling approval'; END IF;
 INSERT INTO claims.ministries(id,code,name,description,is_active,context_kind,require_team_lead_approval)
 VALUES(target,COALESCE(entity->>'code',(SELECT code FROM claims.ministries WHERE id=target)),COALESCE(entity->>'name',(SELECT name FROM claims.ministries WHERE id=target)),entity->>'description',COALESCE((entity->>'is_active')::boolean,true),nullif(entity->>'context_kind',''),COALESCE((entity->>'require_team_lead_approval')::boolean,false))
 ON CONFLICT(id) DO UPDATE SET code=COALESCE(excluded.code,ministries.code),name=COALESCE(excluded.name,ministries.name),description=COALESCE(excluded.description,ministries.description),is_active=CASE WHEN entity?'is_active' THEN excluded.is_active ELSE ministries.is_active END,context_kind=CASE WHEN entity?'context_kind' THEN excluded.context_kind ELSE ministries.context_kind END,require_team_lead_approval=CASE WHEN entity?'require_team_lead_approval' THEN excluded.require_team_lead_approval ELSE ministries.require_team_lead_approval END,updated_at=now();
 RETURN jsonb_build_object('id',target);END IF;
 IF action='create_invitation' THEN
 IF NOT finance THEN RAISE EXCEPTION 'Finance required' USING ERRCODE='42501'; END IF;
 IF nullif(payload->>'role_code','') IS NOT NULL AND payload->>'role_code' NOT IN ('TEAM_LEAD','FINANCE') THEN RAISE EXCEPTION 'Invalid privileged role';END IF;
 IF COALESCE(payload->>'token_hash','')!~'^[0-9a-f]{64}$' OR NOT COALESCE((payload->>'max_uses')::integer BETWEEN 1 AND 1000,false) OR NOT COALESCE((payload->>'expires_in_days')::integer BETWEEN 1 AND 90,false) THEN RAISE EXCEPTION 'Invalid invitation settings';END IF;
 INSERT INTO claims.signup_invitations(token_hash,role_code,created_by,description,expires_at,max_uses) VALUES(payload->>'token_hash',nullif(payload->>'role_code',''),uid,payload->>'description',now()+make_interval(days=>(payload->>'expires_in_days')::integer),(payload->>'max_uses')::integer) RETURNING id INTO target;
 RETURN jsonb_build_object('id',target);END IF;
 IF action IN ('setting','settings') THEN
 IF NOT finance THEN RAISE EXCEPTION 'Finance required' USING ERRCODE='42501'; END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(CASE WHEN action='settings' THEN payload->'settings' ELSE jsonb_build_array(payload) END) LOOP
 IF item->>'key' NOT IN ('claim_form_config','jompay_export_config','approval_thresholds','claim_numbering','organization_profile','notification_settings') OR jsonb_typeof(item->'value')<>'object' THEN RAISE EXCEPTION 'Invalid setting'; END IF;
 IF item->>'key'='claim_form_config' AND ((item->'value'?'max_file_size_mb' AND NOT COALESCE((item->'value'->>'max_file_size_mb')::integer BETWEEN 1 AND 50,false)) OR (item->'value'?'max_attachment_count' AND NOT COALESCE((item->'value'->>'max_attachment_count')::integer BETWEEN 1 AND 30,false))) THEN RAISE EXCEPTION 'Invalid file limits';END IF;
 IF item->>'key'='jompay_export_config' AND COALESCE(item->'value'->>'fail_email_1','')!~'^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' THEN RAISE EXCEPTION 'Enter a valid failure email address'; END IF;
 UPDATE claims.system_settings SET value=value || item->'value',updated_by=uid,updated_at=now() WHERE key=item->>'key';END LOOP;
 RETURN '{}'::jsonb;END IF;
 IF action='finalize_reimbursement_batch' THEN payload=payload || jsonb_build_object('mark_exported',false);END IF;
 -- Only supported legacy operations may reach the preserved engine.
 IF action IN ('finalize_reimbursement_batch','record_batch_export','record_batch_bank_upload','reconcile_batch_instruction','disburse_reimbursement_batch','void_reimbursement_batch','pay','master_save','master_delete','read_notifications','complete_onboarding','comment','delete_claim','revoke_invitation','delete_invitation') THEN
 IF action IN ('record_batch_export','record_batch_bank_upload','disburse_reimbursement_batch') AND EXISTS(SELECT 1 FROM claims.reimbursement_batches WHERE id=(payload->>'batch_id')::uuid AND payment_method='JOMPAY') THEN RAISE EXCEPTION 'JomPAY bank upload/export is blocked until the supplied Alliance template is validated'; END IF;
 RETURN claims_private.legacy_commands_v2(action,payload);
 END IF;
 RAISE EXCEPTION 'Unsupported action: %',action;
END $function$;

-- payment_history_for_finance: type the '[]' default as jsonb.
CREATE OR REPLACE FUNCTION claims_private.payment_history_for_finance(p_payee uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE h record;a jsonb;b jsonb;changed jsonb;rows jsonb='[]'::jsonb;
BEGIN
 IF NOT claims_private.has_role('FINANCE') THEN RAISE EXCEPTION 'Finance required' USING ERRCODE='42501';END IF;
 FOR h IN SELECT d.*,p.full_name AS actor_name FROM claims_private.payment_detail_changes d LEFT JOIN claims.profiles p ON p.id=d.actor_id WHERE d.payee_id=p_payee ORDER BY d.created_at DESC,d.id LOOP
 a=COALESCE(h.old_value,'{}')||jsonb_build_object('account',claims_private.decrypt_bank_account(h.old_value->>'account'));
 b=COALESCE(h.new_value,'{}')||jsonb_build_object('account',claims_private.decrypt_bank_account(h.new_value->>'account'));
 SELECT COALESCE(jsonb_agg(k ORDER BY k),'[]') INTO changed FROM jsonb_object_keys(a||b) keys(k) WHERE a->k IS DISTINCT FROM b->k;
 a=a||jsonb_build_object('account',CASE WHEN nullif(a->>'account','') IS NULL THEN NULL ELSE '****'||right(a->>'account',4) END);
 b=b||jsonb_build_object('account',CASE WHEN nullif(b->>'account','') IS NULL THEN NULL ELSE '****'||right(b->>'account',4) END);
 rows=rows||jsonb_build_array(jsonb_build_object('id',h.id,'created_at',h.created_at,'actor_name',h.actor_name,'old_value',a,'new_value',b,'changed_fields',changed));
 END LOOP;RETURN jsonb_build_object('changes',rows);
END $function$;

-- redact_workspace_snapshot: drop unused inst.
CREATE OR REPLACE FUNCTION claims_private.redact_workspace_snapshot(p_snapshot jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
DECLARE nested_key text;result jsonb=p_snapshot;finance boolean=claims_private.has_role('FINANCE');arr jsonb;entry jsonb;rows jsonb;
BEGIN
 IF NOT claims_private.active_user() THEN RAISE EXCEPTION 'Active account required' USING ERRCODE='42501';END IF;
 IF result?'profiles' THEN
 SELECT COALESCE(jsonb_agg(CASE WHEN finance OR p->>'id'=auth.uid()::text OR p->>'created_by_user_id'=auth.uid()::text THEN
 p || jsonb_build_object('bank_account_number',claims_private.decrypt_bank_account(p->>'bank_account_number'))
 ELSE p-'bank_name'-'bank_code'-'bank_account_holder_name'-'bank_account_number'-'beneficiary_new_ic'-'beneficiary_old_ic'-'beneficiary_business_reg'-'beneficiary_others'-'beneficiary_address'-'phone'-'email'-'jompay_biller_code'-'jompay_reference_1'-'jompay_reference_2' END),'[]') INTO arr FROM jsonb_array_elements(result->'profiles') p;
 result=jsonb_set(result,'{profiles}',arr);END IF;
 IF result?'ministries' THEN
 SELECT COALESCE(jsonb_agg(CASE WHEN finance OR (claims_private.has_role('TEAM_LEAD') AND EXISTS(SELECT 1 FROM claims.ministry_team_leads t WHERE t.ministry_id=(m->>'id')::uuid AND t.user_id=auth.uid())) THEN m ELSE m-'budgets' END),'[]') INTO arr FROM jsonb_array_elements(result->'ministries') m;
 result=jsonb_set(result,'{ministries}',arr);END IF;
 IF result?'claims' THEN
 arr='[]';
 FOR entry IN SELECT value FROM jsonb_array_elements(result->'claims') LOOP
 IF finance OR entry->>'claimant_id'=auth.uid()::text OR EXISTS(SELECT 1 FROM claims.profiles payee WHERE payee.id=(entry->>'claimant_id')::uuid AND payee.created_by_user_id=auth.uid()) THEN
 entry=entry || jsonb_build_object('bank_account_number',claims_private.decrypt_bank_account(entry->>'bank_account_number'));
 IF jsonb_typeof(entry->'approved_snapshot')='object' THEN entry=jsonb_set(entry,'{approved_snapshot,bank_account_number}',COALESCE(to_jsonb(claims_private.decrypt_bank_account(entry->'approved_snapshot'->>'bank_account_number')),'null'::jsonb));END IF;
 ELSE entry=entry-'bank_name'-'bank_code'-'bank_account_holder_name'-'bank_account_number'-'beneficiary_new_ic'-'beneficiary_old_ic'-'beneficiary_business_reg'-'beneficiary_others'-'beneficiary_address'-'approved_snapshot'-'jompay_details';END IF;
 IF finance THEN
 entry=entry || jsonb_build_object('payee_verification_required',COALESCE(entry->>'payee_payment_method','BANK_TRANSFER')<>'JOMPAY' AND (entry->>'payment_details_verified_at' IS NULL) AND NOT EXISTS(SELECT 1 FROM claims.profiles p WHERE p.id=(entry->>'claimant_id')::uuid AND p.verified_payment_revision=p.payment_revision AND p.payment_revision=COALESCE((entry->>'payee_payment_revision')::integer,1) AND
 (p.payment_method='JOMPAY' OR claims_private.decrypt_bank_account(p.bank_account_number)=claims_private.decrypt_bank_account(entry->>'bank_account_number'))));
 END IF;
 IF entry->>'recurring_schedule_id' IS NOT NULL THEN
 entry=entry || jsonb_build_object('recurring_previous_amount',(SELECT nullif(c.total_amount,0) FROM claims.recurring_billing_periods bp JOIN claims.claims c ON c.id=bp.claim_id WHERE bp.schedule_id=(entry->>'recurring_schedule_id')::uuid AND bp.period=(date_trunc('month',(entry->>'recurring_due_date')::date)-interval '1 month')::date));
 END IF;
 FOREACH nested_key IN ARRAY ARRAY['claimant','submitted_by'] LOOP
 IF jsonb_typeof(entry->nested_key)='object' AND NOT finance AND entry->nested_key->>'id'<>auth.uid()::text THEN entry=jsonb_set(entry,ARRAY[nested_key],(entry->nested_key)-'bank_account_number'-'jompay_biller_code'-'jompay_reference_1'-'jompay_reference_2');END IF;
 END LOOP;
 arr=arr||jsonb_build_array(entry);END LOOP;
 result=jsonb_set(result,'{claims}',arr);END IF;
 IF result?'reimbursementBatches' THEN
 arr='[]';IF finance THEN
 FOR entry IN SELECT value FROM jsonb_array_elements(result->'reimbursementBatches') LOOP
 SELECT COALESCE(jsonb_agg(i || jsonb_build_object('beneficiary_account_number',claims_private.decrypt_bank_account(i->>'beneficiary_account_number'))),'[]') INTO rows FROM jsonb_array_elements(entry->'instructions') i;
 arr=arr||jsonb_build_array(entry||jsonb_build_object('instructions',rows));END LOOP;END IF;
 result=jsonb_set(result,'{reimbursementBatches}',arr);END IF;
 IF NOT finance THEN result=result-'auditLogs'-'signupInvitations';END IF;
 RETURN result;
END $function$;

-- nlcc_claim_detail: drop unused arr.
CREATE OR REPLACE FUNCTION claims.nlcc_claim_detail(p_claim_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
DECLARE data jsonb;
BEGIN
 data=claims_private.get_claim_detail(p_claim_id);
 data=jsonb_build_object('claim',(claims_private.redact_workspace_snapshot(jsonb_build_object('claims',jsonb_build_array(data->'claim'))))->'claims'->0);
 IF claims_private.has_role('FINANCE') THEN data=data || jsonb_build_object('classification_changes',COALESCE((SELECT jsonb_agg(to_jsonb(a) ORDER BY created_at) FROM claims.claim_classification_changes a WHERE claim_id=p_claim_id),'[]'));END IF;
 RETURN data;
END $function$;

-- get_claim_detail: drop v_uid, assigned but never read.
CREATE OR REPLACE FUNCTION claims_private.get_claim_detail(p_claim_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_admin boolean;
  v_finance boolean;
  v_claim jsonb;
  v_wrapped jsonb;
BEGIN
  IF NOT claims_private.active_user() THEN
    RAISE EXCEPTION 'Active account required' USING ERRCODE = '42501';
  END IF;

  IF p_claim_id IS NULL OR NOT claims_private.can_read_claim(p_claim_id) THEN
    RAISE EXCEPTION 'Claim not accessible' USING ERRCODE = '42501';
  END IF;

  v_admin := claims_private.has_role('SYSTEM_ADMIN');
  v_finance := claims_private.has_role('FINANCE_OFFICER');

  SELECT
    to_jsonb(c) || jsonb_build_object(
      'submitted_by', (
        SELECT to_jsonb(p) - 'bank_name' - 'bank_code' - 'bank_account_holder_name'
          - 'bank_account_number' - 'beneficiary_new_ic' - 'beneficiary_old_ic'
          - 'beneficiary_business_reg' - 'beneficiary_others' - 'beneficiary_address'
        FROM claims.profiles p
        WHERE p.id = COALESCE(c.submitted_by_user_id, c.claimant_id)
      ),
      'claimant', (
        SELECT to_jsonb(p) - 'bank_name' - 'bank_code' - 'bank_account_holder_name'
          - 'bank_account_number' - 'beneficiary_new_ic' - 'beneficiary_old_ic'
          - 'beneficiary_business_reg' - 'beneficiary_others' - 'beneficiary_address'
        FROM claims.profiles p
        WHERE p.id = c.claimant_id
      ),
      'expenses', COALESCE((
        SELECT jsonb_agg(
          to_jsonb(e) || jsonb_build_object(
            'cost_centre', (SELECT to_jsonb(cc) FROM claims.cost_centres cc WHERE cc.id = e.cost_centre_id),
            'attachments', COALESCE((
              SELECT jsonb_agg(to_jsonb(a))
              FROM claims.claim_attachments a
              WHERE a.expense_id = e.id
            ), '[]'::jsonb)
          ) ORDER BY e.sort_order
        )
        FROM claims.claim_expenses e
        WHERE e.claim_id = c.id
      ), '[]'::jsonb),
      'attachments', COALESCE((
        SELECT jsonb_agg(to_jsonb(a))
        FROM claims.claim_attachments a
        WHERE a.claim_id = c.id
      ), '[]'::jsonb),
      'workflow_steps', COALESCE((
        SELECT jsonb_agg(to_jsonb(s) ORDER BY s.sequence)
        FROM claims.claim_workflow_steps s
        JOIN claims.claim_workflows w ON w.id = s.workflow_id AND w.is_current
        WHERE s.claim_id = c.id
      ), '[]'::jsonb),
      'approval_actions', COALESCE((
        SELECT jsonb_agg(to_jsonb(a) ORDER BY a.created_at DESC)
        FROM claims.approval_actions a
        WHERE a.claim_id = c.id
      ), '[]'::jsonb),
      'comments', COALESCE((
        SELECT jsonb_agg(to_jsonb(cm) ORDER BY cm.created_at)
        FROM claims.claim_comments cm
        WHERE cm.claim_id = c.id
          AND (cm.visibility = 'PUBLIC_WORKFLOW' OR v_admin OR (cm.visibility = 'FINANCE_INTERNAL' AND v_finance))
      ), '[]'::jsonb),
      'finance_review', (
        SELECT to_jsonb(f)
        FROM claims.finance_reviews f
        WHERE f.claim_id = c.id
          AND f.created_at >= COALESCE(c.resubmitted_at, c.submitted_at, c.created_at)
        ORDER BY f.created_at DESC
        LIMIT 1
      ),
      'payment', (
        SELECT to_jsonb(p)
        FROM claims.payments p
        WHERE p.claim_id = c.id
      )
    )
  INTO v_claim
  FROM claims.claims c
  WHERE c.id = p_claim_id;

  v_wrapped := claims_private.redact_workspace_snapshot(
    jsonb_build_object('claims', jsonb_build_array(v_claim))
  );

  RETURN jsonb_build_object('claim', (v_wrapped->'claims')->0);
END $function$;

-- query_claims: drop v_uid, v_admin, v_finance, assigned but never read (auth.uid() and has_role() are read-only).
CREATE OR REPLACE FUNCTION claims_private.query_claims(p_params jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_search text;
  v_status text;
  v_ministry_id uuid;
  v_start_date date;
  v_end_date date;
  v_sort_field text;
  v_sort_dir text;
  v_page integer;
  v_page_size integer;
  v_offset integer;
  v_total_count integer;
  v_items jsonb;
  v_redacted jsonb;
  v_summary jsonb;
BEGIN
  IF NOT claims_private.active_user() THEN
    RAISE EXCEPTION 'Active account required' USING ERRCODE = '42501';
  END IF;


  v_search := lower(trim(COALESCE(p_params->>'search', '')));
  v_status := NULLIF(trim(COALESCE(p_params->>'status', '')), '');
  IF v_status = 'ALL' THEN
    v_status := NULL;
  END IF;

  IF NULLIF(trim(COALESCE(p_params->>'ministry_id', '')), '') IS NOT NULL
     AND trim(p_params->>'ministry_id') <> 'ALL' THEN
    v_ministry_id := (p_params->>'ministry_id')::uuid;
  END IF;

  IF NULLIF(trim(COALESCE(p_params->>'start_date', '')), '') IS NOT NULL THEN
    v_start_date := (p_params->>'start_date')::date;
  END IF;

  IF NULLIF(trim(COALESCE(p_params->>'end_date', '')), '') IS NOT NULL THEN
    v_end_date := (p_params->>'end_date')::date;
  END IF;

  v_sort_field := COALESCE(NULLIF(trim(COALESCE(p_params->>'sort_field', '')), ''), 'created_at');
  v_sort_dir := CASE WHEN lower(COALESCE(p_params->>'sort_dir', 'desc')) = 'asc' THEN 'asc' ELSE 'desc' END;
  v_page := GREATEST(1, COALESCE((p_params->>'page')::integer, 1));
  v_page_size := LEAST(100, GREATEST(1, COALESCE((p_params->>'page_size')::integer, 25)));
  v_offset := (v_page - 1) * v_page_size;

  WITH readable_claims AS (
    SELECT c.*, m.name AS ministry_name
    FROM claims.claims c
    LEFT JOIN claims.ministries m ON m.id = c.ministry_id
    WHERE claims_private.can_read_claim(c.id)
  ),
  summary_agg AS (
    SELECT jsonb_build_object(
      'total_claims', COUNT(*),
      'total_amount', COALESCE(SUM(total_amount), 0),
      'pending_count', COUNT(*) FILTER (WHERE status IN ('SUBMITTED', 'PENDING_MINISTRY_APPROVAL', 'PENDING_FINANCE_REVIEW', 'PENDING_FINAL_APPROVAL')),
      'pending_amount', COALESCE(SUM(total_amount) FILTER (WHERE status IN ('SUBMITTED', 'PENDING_MINISTRY_APPROVAL', 'PENDING_FINANCE_REVIEW', 'PENDING_FINAL_APPROVAL')), 0),
      'approved_count', COUNT(*) FILTER (WHERE status IN ('APPROVED', 'APPROVED_FOR_PAYMENT')),
      'approved_amount', COALESCE(SUM(total_amount) FILTER (WHERE status IN ('APPROVED', 'APPROVED_FOR_PAYMENT')), 0),
      'paid_count', COUNT(*) FILTER (WHERE status = 'PAID'),
      'paid_amount', COALESCE(SUM(total_amount) FILTER (WHERE status = 'PAID'), 0),
      'returned_count', COUNT(*) FILTER (WHERE status = 'RETURNED_FOR_CLARIFICATION'),
      'rejected_count', COUNT(*) FILTER (WHERE status = 'REJECTED'),
      'draft_count', COUNT(*) FILTER (WHERE status = 'DRAFT')
    ) AS stats
    FROM readable_claims
  ),
  filtered AS (
    SELECT rc.*
    FROM readable_claims rc
    WHERE (v_ministry_id IS NULL OR rc.ministry_id = v_ministry_id)
      AND (
        v_status IS NULL
        OR (v_status = 'PENDING' AND rc.status IN ('SUBMITTED', 'PENDING_MINISTRY_APPROVAL', 'PENDING_FINANCE_REVIEW', 'PENDING_FINAL_APPROVAL'))
        OR rc.status = v_status
      )
      AND (v_start_date IS NULL OR rc.claim_date >= v_start_date)
      AND (v_end_date IS NULL OR rc.claim_date <= v_end_date)
      AND (
        v_search = ''
        OR lower(COALESCE(rc.claim_number, '')) LIKE '%' || v_search || '%'
        OR lower(COALESCE(rc.purpose, '')) LIKE '%' || v_search || '%'
        OR lower(COALESCE(rc.claimant_name, '')) LIKE '%' || v_search || '%'
        OR lower(COALESCE(rc.claimant_email, '')) LIKE '%' || v_search || '%'
        OR lower(COALESCE(rc.ministry_name, '')) LIKE '%' || v_search || '%'
      )
  ),
  counted AS (
    SELECT COUNT(*)::integer AS cnt FROM filtered
  ),
  paged AS (
    SELECT f.*
    FROM filtered f
    ORDER BY
      CASE WHEN v_sort_field = 'claim_date' AND v_sort_dir = 'asc' THEN f.claim_date END ASC,
      CASE WHEN v_sort_field = 'claim_date' AND v_sort_dir = 'desc' THEN f.claim_date END DESC,
      CASE WHEN v_sort_field = 'submitted_at' AND v_sort_dir = 'asc' THEN COALESCE(f.submitted_at, f.created_at) END ASC,
      CASE WHEN v_sort_field = 'submitted_at' AND v_sort_dir = 'desc' THEN COALESCE(f.submitted_at, f.created_at) END DESC,
      CASE WHEN v_sort_field = 'total_amount' AND v_sort_dir = 'asc' THEN f.total_amount END ASC,
      CASE WHEN v_sort_field = 'total_amount' AND v_sort_dir = 'desc' THEN f.total_amount END DESC,
      CASE WHEN v_sort_field = 'status' AND v_sort_dir = 'asc' THEN f.status END ASC,
      CASE WHEN v_sort_field = 'status' AND v_sort_dir = 'desc' THEN f.status END DESC,
      CASE WHEN v_sort_field = 'claim_number' AND v_sort_dir = 'asc' THEN COALESCE(f.claim_number, '') END ASC,
      CASE WHEN v_sort_field = 'claim_number' AND v_sort_dir = 'desc' THEN COALESCE(f.claim_number, '') END DESC,
      CASE WHEN v_sort_dir = 'asc' THEN f.created_at END ASC,
      f.created_at DESC,
      f.id DESC
    LIMIT v_page_size
    OFFSET v_offset
  )
  SELECT
    (SELECT cnt FROM counted),
    (SELECT stats FROM summary_agg),
    COALESCE((
      SELECT jsonb_agg(
        (to_jsonb(p) - 'ministry_name') || jsonb_build_object(
          'expense_count', (SELECT COUNT(*)::integer FROM claims.claim_expenses e WHERE e.claim_id = p.id),
          'attachment_count', (SELECT COUNT(*)::integer FROM claims.claim_attachments a WHERE a.claim_id = p.id),
          'workflow_steps', COALESCE((
            SELECT jsonb_agg(to_jsonb(s) ORDER BY s.sequence)
            FROM claims.claim_workflow_steps s
            JOIN claims.claim_workflows w ON w.id = s.workflow_id AND w.is_current
            WHERE s.claim_id = p.id
          ), '[]'::jsonb),
          'finance_review', (
            SELECT to_jsonb(fr)
            FROM claims.finance_reviews fr
            WHERE fr.claim_id = p.id
              AND fr.created_at >= COALESCE(p.resubmitted_at, p.submitted_at, p.created_at)
            ORDER BY fr.created_at DESC
            LIMIT 1
          ),
          'payment', (
            SELECT to_jsonb(py)
            FROM claims.payments py
            WHERE py.claim_id = p.id
          )
        )
      )
      FROM paged p
    ), '[]'::jsonb)
  INTO v_total_count, v_summary, v_items;

  v_redacted := claims_private.redact_workspace_snapshot(
    jsonb_build_object('claims', v_items)
  );

  RETURN jsonb_build_object(
    'items', v_redacted->'claims',
    'total_count', COALESCE(v_total_count, 0),
    'page', v_page,
    'page_size', v_page_size,
    'total_pages', GREATEST(1, CEIL(COALESCE(v_total_count, 0)::numeric / v_page_size)::integer),
    'summary', COALESCE(v_summary, '{}'::jsonb)
  );
END $function$;

-- paginate_claims: drop v_uid, v_admin, v_finance, assigned but never read (auth.uid() and has_role() are read-only).
CREATE OR REPLACE FUNCTION claims_private.paginate_claims(p_params jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_search text;
  v_status text;
  v_ministry_id uuid;
  v_start_date date;
  v_end_date date;
  v_voucher text;
  v_sort_field text;
  v_sort_dir text;
  v_page integer;
  v_page_size integer;
  v_offset integer;
  v_total_count integer;
  v_items jsonb;
  v_redacted jsonb;
  v_summary jsonb;
BEGIN
  IF NOT claims_private.active_user() THEN
    RAISE EXCEPTION 'Active account required' USING ERRCODE = '42501';
  END IF;


  v_search := lower(trim(COALESCE(p_params->>'search', '')));
  v_voucher := lower(trim(COALESCE(p_params->>'disbursement_voucher', '')));
  v_status := NULLIF(trim(COALESCE(p_params->>'status', '')), '');
  IF v_status = 'ALL' THEN
    v_status := NULL;
  END IF;

  IF NULLIF(trim(COALESCE(p_params->>'ministry_id', '')), '') IS NOT NULL
     AND trim(p_params->>'ministry_id') <> 'ALL' THEN
    v_ministry_id := (p_params->>'ministry_id')::uuid;
  END IF;

  IF NULLIF(trim(COALESCE(p_params->>'start_date', '')), '') IS NOT NULL THEN
    v_start_date := (p_params->>'start_date')::date;
  END IF;

  IF NULLIF(trim(COALESCE(p_params->>'end_date', '')), '') IS NOT NULL THEN
    v_end_date := (p_params->>'end_date')::date;
  END IF;

  v_sort_field := COALESCE(NULLIF(trim(COALESCE(p_params->>'sort_field', '')), ''), 'created_at');
  v_sort_dir := CASE WHEN lower(COALESCE(p_params->>'sort_dir', 'desc')) = 'asc' THEN 'asc' ELSE 'desc' END;
  v_page := GREATEST(1, COALESCE((p_params->>'page')::integer, 1));
  v_page_size := LEAST(100, GREATEST(1, COALESCE((p_params->>'page_size')::integer, 25)));
  v_offset := (v_page - 1) * v_page_size;

  WITH readable_claims AS (
    SELECT c.*, m.name AS ministry_name
    FROM claims.claims c
    LEFT JOIN claims.ministries m ON m.id = c.ministry_id
    WHERE claims_private.can_read_claim(c.id)
  ),
  summary_agg AS (
    SELECT jsonb_build_object(
      'total_claims', COUNT(*),
      'total_amount', COALESCE(SUM(total_amount), 0),
      'pending_count', COUNT(*) FILTER (WHERE status IN ('SUBMITTED', 'PENDING_MINISTRY_APPROVAL', 'PENDING_FINANCE_REVIEW', 'PENDING_FINAL_APPROVAL')),
      'pending_amount', COALESCE(SUM(total_amount) FILTER (WHERE status IN ('SUBMITTED', 'PENDING_MINISTRY_APPROVAL', 'PENDING_FINANCE_REVIEW', 'PENDING_FINAL_APPROVAL')), 0),
      'approved_count', COUNT(*) FILTER (WHERE status IN ('APPROVED', 'APPROVED_FOR_PAYMENT')),
      'approved_amount', COALESCE(SUM(total_amount) FILTER (WHERE status IN ('APPROVED', 'APPROVED_FOR_PAYMENT')), 0),
      'paid_count', COUNT(*) FILTER (WHERE status = 'PAID'),
      'paid_amount', COALESCE(SUM(total_amount) FILTER (WHERE status = 'PAID'), 0),
      'returned_count', COUNT(*) FILTER (WHERE status = 'RETURNED_FOR_CLARIFICATION'),
      'rejected_count', COUNT(*) FILTER (WHERE status = 'REJECTED'),
      'draft_count', COUNT(*) FILTER (WHERE status = 'DRAFT')
    ) AS stats
    FROM readable_claims
  ),
  filtered AS (
    SELECT rc.*
    FROM readable_claims rc
    WHERE (v_ministry_id IS NULL OR rc.ministry_id = v_ministry_id)
      AND (
        v_status IS NULL
        OR (v_status = 'PENDING' AND rc.status IN ('SUBMITTED', 'PENDING_MINISTRY_APPROVAL', 'PENDING_FINANCE_REVIEW', 'PENDING_FINAL_APPROVAL'))
        OR rc.status = v_status
      )
      AND (v_start_date IS NULL OR rc.claim_date >= v_start_date)
      AND (v_end_date IS NULL OR rc.claim_date <= v_end_date)
      AND (
        v_voucher = ''
        OR rc.active_instruction_id IN (
          SELECT id FROM claims.reimbursement_batch_instructions WHERE lower(payment_description) LIKE '%' || v_voucher || '%'
        )
        OR rc.id IN (
          SELECT ric.claim_id
          FROM claims.reimbursement_instruction_claims ric
          JOIN claims.reimbursement_batch_instructions rbi ON rbi.id = ric.instruction_id
          WHERE lower(rbi.payment_description) LIKE '%' || v_voucher || '%'
        )
        OR EXISTS (
          SELECT 1 FROM claims.payments p
          WHERE p.claim_id = rc.id
            AND (lower(COALESCE(p.payment_reference, '')) LIKE '%' || v_voucher || '%' OR lower(COALESCE(p.notes, '')) LIKE '%' || v_voucher || '%')
        )
      )
      AND (
        v_search = ''
        OR lower(COALESCE(rc.claim_number, '')) LIKE '%' || v_search || '%'
        OR lower(COALESCE(rc.purpose, '')) LIKE '%' || v_search || '%'
        OR lower(COALESCE(rc.claimant_name, '')) LIKE '%' || v_search || '%'
        OR lower(COALESCE(rc.claimant_email, '')) LIKE '%' || v_search || '%'
        OR lower(COALESCE(rc.ministry_name, '')) LIKE '%' || v_search || '%'
        OR rc.active_instruction_id IN (
          SELECT id FROM claims.reimbursement_batch_instructions WHERE lower(payment_description) LIKE '%' || v_search || '%'
        )
        OR rc.id IN (
          SELECT ric.claim_id
          FROM claims.reimbursement_instruction_claims ric
          JOIN claims.reimbursement_batch_instructions rbi ON rbi.id = ric.instruction_id
          WHERE lower(rbi.payment_description) LIKE '%' || v_search || '%'
        )
        OR rc.active_batch_id IN (
          SELECT id FROM claims.reimbursement_batches WHERE lower(batch_number) LIKE '%' || v_search || '%'
        )
        OR rc.id IN (
          SELECT ric.claim_id
          FROM claims.reimbursement_instruction_claims ric
          JOIN claims.reimbursement_batches rb ON rb.id = ric.batch_id
          WHERE lower(rb.batch_number) LIKE '%' || v_search || '%'
        )
        OR EXISTS (
          SELECT 1 FROM claims.payments p
          WHERE p.claim_id = rc.id
            AND (
              lower(COALESCE(p.payment_reference, '')) LIKE '%' || v_search || '%'
              OR lower(COALESCE(p.notes, '')) LIKE '%' || v_search || '%'
            )
        )
      )
  ),
  counted AS (
    SELECT COUNT(*)::integer AS cnt FROM filtered
  ),
  paged AS (
    SELECT f.*
    FROM filtered f
    ORDER BY
      CASE WHEN v_sort_field = 'claim_date' AND v_sort_dir = 'asc' THEN f.claim_date END ASC,
      CASE WHEN v_sort_field = 'claim_date' AND v_sort_dir = 'desc' THEN f.claim_date END DESC,
      CASE WHEN v_sort_field = 'submitted_at' AND v_sort_dir = 'asc' THEN COALESCE(f.submitted_at, f.created_at) END ASC,
      CASE WHEN v_sort_field = 'submitted_at' AND v_sort_dir = 'desc' THEN COALESCE(f.submitted_at, f.created_at) END DESC,
      CASE WHEN v_sort_field = 'total_amount' AND v_sort_dir = 'asc' THEN f.total_amount END ASC,
      CASE WHEN v_sort_field = 'total_amount' AND v_sort_dir = 'desc' THEN f.total_amount END DESC,
      CASE WHEN v_sort_field = 'status' AND v_sort_dir = 'asc' THEN f.status END ASC,
      CASE WHEN v_sort_field = 'status' AND v_sort_dir = 'desc' THEN f.status END DESC,
      CASE WHEN v_sort_field = 'claim_number' AND v_sort_dir = 'asc' THEN COALESCE(f.claim_number, '') END ASC,
      CASE WHEN v_sort_field = 'claim_number' AND v_sort_dir = 'desc' THEN COALESCE(f.claim_number, '') END DESC,
      CASE WHEN v_sort_dir = 'asc' THEN f.created_at END ASC,
      f.created_at DESC,
      f.id DESC
    LIMIT v_page_size
    OFFSET v_offset
  )
  SELECT
    (SELECT cnt FROM counted),
    (SELECT stats FROM summary_agg),
    COALESCE((
      SELECT jsonb_agg(
        (to_jsonb(p) - 'ministry_name') || jsonb_build_object(
          'disbursement_voucher', COALESCE(
            (
              SELECT rbi.payment_description
              FROM claims.reimbursement_batch_instructions rbi
              WHERE rbi.id = p.active_instruction_id
            ),
            (
              SELECT rbi.payment_description
              FROM claims.reimbursement_instruction_claims ric
              JOIN claims.reimbursement_batch_instructions rbi ON rbi.id = ric.instruction_id
              WHERE ric.claim_id = p.id
              ORDER BY ric.created_at DESC
              LIMIT 1
            ),
            (
              SELECT substring(COALESCE(pay.payment_reference, pay.notes) from 'P[0-9]{6}')
              FROM claims.payments pay
              WHERE pay.claim_id = p.id
              ORDER BY pay.created_at DESC
              LIMIT 1
            )
          ),
          'batch_number', COALESCE(
            (
              SELECT rb.batch_number
              FROM claims.reimbursement_batches rb
              WHERE rb.id = p.active_batch_id
            ),
            (
              SELECT rb.batch_number
              FROM claims.reimbursement_instruction_claims ric
              JOIN claims.reimbursement_batches rb ON rb.id = ric.batch_id
              WHERE ric.claim_id = p.id
              ORDER BY ric.created_at DESC
              LIMIT 1
            )
          ),
          'disbursement_line_order', COALESCE(
            (
              SELECT rbi.line_order
              FROM claims.reimbursement_batch_instructions rbi
              WHERE rbi.id = p.active_instruction_id
            ),
            (
              SELECT rbi.line_order
              FROM claims.reimbursement_instruction_claims ric
              JOIN claims.reimbursement_batch_instructions rbi ON rbi.id = ric.instruction_id
              WHERE ric.claim_id = p.id
              ORDER BY ric.created_at DESC
              LIMIT 1
            )
          ),
          'expense_count', (SELECT COUNT(*)::integer FROM claims.claim_expenses e WHERE e.claim_id = p.id),
          'attachment_count', (SELECT COUNT(*)::integer FROM claims.claim_attachments a WHERE a.claim_id = p.id),
          'workflow_steps', COALESCE((
            SELECT jsonb_agg(to_jsonb(s) ORDER BY s.sequence)
            FROM claims.claim_workflow_steps s
            JOIN claims.claim_workflows w ON w.id = s.workflow_id AND w.is_current
            WHERE s.claim_id = p.id
          ), '[]'::jsonb),
          'finance_review', (
            SELECT to_jsonb(fr)
            FROM claims.finance_reviews fr
            WHERE fr.claim_id = p.id
              AND fr.created_at >= COALESCE(p.resubmitted_at, p.submitted_at, p.created_at)
            ORDER BY fr.created_at DESC
            LIMIT 1
          ),
          'payment', (
            SELECT to_jsonb(pay)
            FROM claims.payments pay
            WHERE pay.claim_id = p.id
            ORDER BY pay.created_at DESC
            LIMIT 1
          )
        )
      )
      FROM paged p
    ), '[]'::jsonb)
  INTO v_total_count, v_summary, v_items;

  v_redacted := claims_private.redact_workspace_snapshot(jsonb_build_object('claims', v_items));
  v_items := COALESCE(v_redacted->'claims', '[]'::jsonb);

  RETURN jsonb_build_object(
    'items', v_items,
    'total_count', COALESCE(v_total_count, 0),
    'page', v_page,
    'page_size', v_page_size,
    'total_pages', CEIL(COALESCE(v_total_count, 0)::numeric / v_page_size)::integer,
    'summary', v_summary
  );
END $function$;

-- save_claim_v2: drop unused result, and saved_attachments plus the read-only query that filled it.
CREATE OR REPLACE FUNCTION claims_private.save_claim_v2(action text, payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
DECLARE uid uuid=auth.uid(); c claims.claims; p claims.profiles; cid uuid; eid uuid; item jsonb; a jsonb;
 cfg jsonb; acct text; bank text; cat text; previous text; total numeric=0;
BEGIN
 IF NOT claims_private.active_user() THEN RAISE EXCEPTION 'Active account required' USING ERRCODE='42501'; END IF;
 SELECT value INTO cfg FROM claims.system_settings WHERE key='claim_form_config';
 IF payload->>'request_key' IS NOT NULL THEN
 PERFORM pg_advisory_xact_lock(hashtextextended(uid::text || (payload->>'request_key')::uuid::text,0));
 SELECT id INTO cid FROM claims.claims WHERE submitted_by_user_id=uid AND request_key=(payload->>'request_key')::uuid;
 IF cid IS NOT NULL AND EXISTS(SELECT 1 FROM claims.claims WHERE id=cid AND status NOT IN ('DRAFT','RETURNED_FOR_CLARIFICATION')) THEN RETURN jsonb_build_object('id',cid); END IF;
 END IF;
 cid=COALESCE(NULLIF(payload->>'id','')::uuid,cid);
 IF cid IS NOT NULL THEN
 SELECT * INTO c FROM claims.claims WHERE id=cid FOR UPDATE;
 IF c.id IS NULL OR (COALESCE(c.submitted_by_user_id,c.claimant_id)<>uid AND NOT (claims_private.has_role('FINANCE') AND c.recurring_schedule_id IS NOT NULL)) OR c.status NOT IN ('DRAFT','RETURNED_FOR_CLARIFICATION') THEN RAISE EXCEPTION 'This claim cannot be edited' USING ERRCODE='42501'; END IF;
 IF c.version IS DISTINCT FROM (payload->>'version')::integer THEN RAISE EXCEPTION 'This claim changed. Refresh before saving' USING ERRCODE='PT409'; END IF;
 END IF;
 previous=COALESCE(c.status,'DRAFT');
 SELECT * INTO p FROM claims.profiles WHERE id=COALESCE(nullif(payload->>'payee_profile_id','')::uuid,uid) AND status='ACTIVE';
 IF p.id IS NULL OR (p.id<>uid AND NOT p.is_payee_only AND NOT claims_private.has_role('FINANCE')) THEN RAISE EXCEPTION 'Choose yourself or an active supplier' USING ERRCODE='42501'; END IF;
 -- Existing Draft/Returned payee snapshots stay unchanged unless the submitter explicitly refreshes the supplier.
 IF c.id IS NOT NULL AND c.claimant_id=p.id AND p.id<>uid AND NOT COALESCE((payload->>'refresh_payee_details')::boolean,false) THEN
 p.bank_code=c.bank_code;p.bank_name=c.bank_name;p.bank_account_number=c.bank_account_number;p.bank_account_holder_name=c.bank_account_holder_name;
 p.payment_method=c.payee_payment_method;p.payment_revision=c.payee_payment_revision;
 p.jompay_biller_name=c.jompay_details->>'biller_name';p.jompay_biller_code=c.jompay_details->>'biller_code';p.jompay_reference_1=c.jompay_details->>'reference_1';p.jompay_reference_2=c.jompay_details->>'reference_2';
 p.beneficiary_new_ic=c.beneficiary_new_ic;p.beneficiary_old_ic=c.beneficiary_old_ic;p.beneficiary_business_reg=c.beneficiary_business_reg;p.beneficiary_others=c.beneficiary_others;p.beneficiary_address=c.beneficiary_address;
 END IF;
 IF jsonb_typeof(payload->'expenses') IS DISTINCT FROM 'array' OR jsonb_array_length(payload->'expenses')>100 THEN RAISE EXCEPTION 'Invalid item list'; END IF;
 IF action='submit_claim' THEN
 PERFORM claims_private.validate_claim_context(nullif(payload->>'ministry_id','')::uuid,payload->>'context_kind',nullif(payload->>'context_value_id','')::uuid,payload->>'context_name');
 IF jsonb_array_length(payload->'expenses')=0 THEN RAISE EXCEPTION 'Add at least one item'; END IF;
 END IF;
 bank=claims_private.resolve_canonical_swift_code(COALESCE(nullif(payload->>'bank_code',''),p.bank_code,p.bank_name));
 acct=COALESCE(nullif(regexp_replace(payload->>'bank_account_number','[\s\-]','','g'),''),claims_private.decrypt_bank_account(p.bank_account_number));
 -- Supplier details are managed centrally, never silently changed by a claimant.
 IF p.id<>uid THEN bank=p.bank_code;acct=claims_private.decrypt_bank_account(p.bank_account_number); END IF;
 IF action='submit_claim' AND p.payment_method='BANK_TRANSFER' AND (bank IS NULL OR COALESCE(acct,'') !~ '^[0-9]{6,20}$' OR COALESCE(nullif(payload->>'bank_account_holder_name',''),p.bank_account_holder_name,p.full_name) IS NULL) THEN RAISE EXCEPTION 'Complete the bank, account number and account holder name'; END IF;
 IF action='submit_claim' AND p.payment_method='JOMPAY' AND (COALESCE(p.jompay_biller_code,'')!~'^[0-9]+$' OR nullif(trim(p.jompay_reference_1),'') IS NULL) THEN RAISE EXCEPTION 'JomPAY payee needs Biller Code and Reference 1'; END IF;
 IF cid IS NULL THEN
 INSERT INTO claims.claims(submitted_by_user_id,claimant_id,claimant_name,ministry_id,claim_date,purpose,request_key)
 VALUES(uid,p.id,COALESCE(nullif(payload->>'claimant_name',''),p.full_name),nullif(payload->>'ministry_id','')::uuid,COALESCE(nullif(payload->>'claim_date','')::date,(now() AT TIME ZONE 'Asia/Kuala_Lumpur')::date),COALESCE(payload->>'purpose',''),nullif(payload->>'request_key','')::uuid) RETURNING id INTO cid;
 END IF;
 UPDATE claims.claims SET claimant_id=p.id,claimant_name=COALESCE(payload->>'claimant_name',p.full_name),claimant_email=COALESCE(payload->>'claimant_email',p.email),claimant_phone=COALESCE(payload->>'claimant_phone',p.phone),
 bank_code=bank,bank_name=(SELECT bank_name FROM claims.bank_directory WHERE swift_code=bank),bank_account_number=claims_private.encrypt_bank_account(acct),
 bank_account_holder_name=CASE WHEN p.id<>uid THEN p.bank_account_holder_name ELSE COALESCE(nullif(payload->>'bank_account_holder_name',''),p.bank_account_holder_name,p.full_name) END,
 beneficiary_new_ic=COALESCE(payload->>'beneficiary_new_ic',p.beneficiary_new_ic),beneficiary_old_ic=COALESCE(payload->>'beneficiary_old_ic',p.beneficiary_old_ic),beneficiary_business_reg=COALESCE(payload->>'beneficiary_business_reg',p.beneficiary_business_reg),beneficiary_others=COALESCE(payload->>'beneficiary_others',p.beneficiary_others),beneficiary_address=COALESCE(payload->>'beneficiary_address',p.beneficiary_address),
 ministry_id=nullif(payload->>'ministry_id','')::uuid,claim_date=COALESCE(nullif(payload->>'claim_date','')::date,(now() AT TIME ZONE 'Asia/Kuala_Lumpur')::date),purpose=COALESCE(payload->>'purpose',''),internal_reference=nullif(payload->>'internal_reference',''),
 context_kind=payload->>'context_kind',context_value_id=nullif(payload->>'context_value_id','')::uuid,context_name=nullif(trim(payload->>'context_name'),''),
 payee_payment_method=p.payment_method,payee_payment_revision=p.payment_revision,
 jompay_details=CASE WHEN p.payment_method='JOMPAY' THEN jsonb_build_object('biller_name',p.jompay_biller_name,'biller_code',p.jompay_biller_code,'reference_1',p.jompay_reference_1,'reference_2',p.jompay_reference_2) END,
 payment_details_verified_at=NULL,payment_details_verified_by=NULL,version=version+1,updated_at=now() WHERE id=cid;
 -- Keep access to existing shared paths during replacement, then retain only selected rows.
 DELETE FROM claims.claim_expenses WHERE claim_id=cid;
 FOR item IN SELECT value FROM jsonb_array_elements(payload->'expenses') LOOP
 PERFORM claims_private.validate_claim_item(item,action='submit_claim');
 IF action='submit_claim' AND COALESCE((cfg->>'require_vendor_name')::boolean,false) AND nullif(trim(item->>'vendor'),'') IS NULL THEN RAISE EXCEPTION 'Supplier / merchant is required'; END IF;
 SELECT code INTO cat FROM claims.expense_categories WHERE id=nullif(item->>'expense_category_id','')::uuid;
 INSERT INTO claims.claim_expenses(claim_id,expense_date,expense_category_id,vendor,description,amount,sort_order,beneficiary_type,invoice_number)
 VALUES(cid,COALESCE(nullif(item->>'expense_date','')::date,(now() AT TIME ZONE 'Asia/Kuala_Lumpur')::date),nullif(item->>'expense_category_id','')::uuid,nullif(trim(item->>'vendor'),''),COALESCE(item->>'description',''),COALESCE(nullif(item->>'amount','')::numeric,0),COALESCE((item->>'sort_order')::integer,0),
 CASE WHEN cat IN ('V2_FOOD','V2_TRANSPORT','V2_ACCOMMODATION','V2_GIFTS','V2_MEMBER_CARE','V2_SUPPORT') THEN nullif(item->>'beneficiary_type','') END,nullif(item->>'invoice_number','')) RETURNING id INTO eid;
 IF jsonb_typeof(item->'attachment')='object' THEN PERFORM claims_private.attach_claim_file(cid,eid,item->'attachment'); END IF;
 FOR a IN SELECT value FROM jsonb_array_elements(COALESCE(payload->'attachments','[]')) WHERE value->>'expense_temp_id'=item->>'temp_id' OR value->>'expense_id'=item->>'id' LOOP PERFORM claims_private.attach_claim_file(cid,eid,a); END LOOP;
 END LOOP;
 FOR a IN SELECT value FROM jsonb_array_elements(COALESCE(payload->'attachments','[]')) LOOP PERFORM claims_private.attach_claim_file(cid,NULL,a); END LOOP;
 DELETE FROM claims.claim_attachments a WHERE a.claim_id=cid AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(COALESCE(payload->'attachments','[]')) x WHERE x->>'storage_path'=a.storage_path) AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(payload->'expenses') x WHERE x->'attachment'->>'storage_path'=a.storage_path);
 IF action='submit_claim' AND COALESCE((cfg->>'require_receipt_for_all_expenses')::boolean,false) AND NOT EXISTS(SELECT 1 FROM claims.claim_attachments WHERE claim_id=cid) THEN RAISE EXCEPTION 'Attach a receipt'; END IF;
 SELECT COALESCE(sum(amount),0) INTO total FROM claims.claim_expenses WHERE claim_id=cid;
 UPDATE claims.claims SET total_amount=total WHERE id=cid;
 IF action='submit_claim' THEN
 UPDATE claims.claims SET claim_number=COALESCE(claim_number,claims.generate_claim_number()),status='SUBMITTED',submitted_at=COALESCE(submitted_at,now()),resubmitted_at=CASE WHEN previous='RETURNED_FOR_CLARIFICATION' THEN now() ELSE resubmitted_at END,clarification_reason=NULL,rejection_reason=NULL WHERE id=cid;
 PERFORM claims_private.build_workflow(cid);
 INSERT INTO claims.approval_actions(claim_id,actor_id,actor_role,action,previous_status,new_status)
 SELECT cid,uid,'MEMBER',CASE WHEN previous='RETURNED_FOR_CLARIFICATION' THEN 'RESUBMIT' ELSE 'SUBMIT' END,previous,status FROM claims.claims WHERE id=cid;
 PERFORM claims_private.notify_claim(cid,'Claim submitted');
 ELSE UPDATE claims.claims SET status=CASE WHEN previous='RETURNED_FOR_CLARIFICATION' THEN previous ELSE 'DRAFT' END WHERE id=cid;
 END IF;
 RETURN jsonb_build_object('id',cid);
END $function$;

-- Row Level Security: policies that anon can never pass become signed-in only.
-- Many Shepherd (and some storage) policies have no role, so they also apply to anon,
-- yet they call lms/claims functions that anon may not execute. On Postgres 17.6 an
-- anonymous request that reaches one (for example any anonymous storage upload, in
-- any bucket) crashes the database backend and restarts every connection; on newer
-- versions it fails with "permission denied" instead of a plain RLS refusal. Those
-- functions are false for anon anyway, so limiting the policies to authenticated
-- changes no access. The same fix belongs in the Shepherd repo.
DO $policies$
DECLARE p record;
BEGIN
  FOR p IN
    SELECT DISTINCT pol.schemaname, pol.tablename, pol.policyname
    FROM pg_policies pol
    CROSS JOIN LATERAL regexp_matches(
      coalesce(pol.qual, '') || ' ' || coalesce(pol.with_check, ''),
      '(lms|claims|claims_private)\.([a-z_]+)\(', 'g') AS m
    JOIN pg_proc f ON f.proname = m[2] AND f.pronamespace = m[1]::regnamespace
    WHERE pol.schemaname IN ('lms', 'claims', 'pos', 'storage')
      AND pol.roles = '{public}'::name[]
      AND NOT has_function_privilege('anon', f.oid, 'EXECUTE')
  LOOP
    EXECUTE format('ALTER POLICY %I ON %I.%I TO authenticated', p.policyname, p.schemaname, p.tablename);
  END LOOP;
END
$policies$;
