const { createClient } = require('@supabase/supabase-js');
const WebSocket = require('ws');

// Initialize Supabase Client
const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_KEY;

if (!supabaseUrl || !supabaseKey) {
  console.error("FATAL: Supabase URL and Key are required in the .env file.");
  process.exit(1);
}

const supabase = createClient(supabaseUrl, supabaseKey, {
  auth: { persistSession: false },
  realtime: { transport: WebSocket }
});

function normalizeSchemeText(str) {
  return String(str || '')
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function getEligibilityCriteria(item) {
  return String(item.Eligibility_Criteria || item.Eligibilty_criteria || '').trim();
}

async function seedSchemes(schemesData) {
  const { data, error } = await supabase.from('schemes').select('id').limit(1);
  if (error) throw new Error(`Failed checking schemes table: ${error.message}`);

  if (!data || data.length === 0) {
    const formatted = schemesData.map(item => ({
      scheme_name: (item.Scheme_Name || '').trim(),
      description: (item.Description || '').trim(),
      eligibility_criteria: getEligibilityCriteria(item),
      state: (item.State || '').trim(),
      image_url: item.Image || '',
      links: item.Links || ''
    }));

    const { error: insertError } = await supabase.from('schemes').insert(formatted);
    if (insertError) {
      if (insertError.code === '42703' || /eligibility_criteria/i.test(insertError.message || '')) {
        console.warn("Supabase 'schemes' table lacks 'eligibility_criteria' column; seeding without it and using JSON fallback.");
        const legacyFormatted = formatted.map(({ eligibility_criteria, ...rest }) => rest);
        const { error: legacyErr } = await supabase.from('schemes').insert(legacyFormatted);
        if (legacyErr) throw new Error(`Failed seeding schemes: ${legacyErr.message}`);
      } else {
        throw new Error(`Failed seeding schemes: ${insertError.message}`);
      }
    }
    return;
  }

  // Backfill eligibility_criteria on existing rows if the column exists
  const { data: existingRows, error: colErr } = await supabase
    .from('schemes')
    .select('id, scheme_name, state, eligibility_criteria');

  if (colErr) {
    if (colErr.code === '42703' || /eligibility_criteria/i.test(colErr.message || '')) {
      console.warn("Supabase 'schemes' table lacks 'eligibility_criteria' column; serving Eligibility_Criteria via JSON fallback.");
      return;
    }
    throw new Error(`Failed reading schemes for backfill: ${colErr.message}`);
  }

  const lookup = new Map();
  for (const item of schemesData) {
    const key = `${normalizeSchemeText(item.Scheme_Name)}||${normalizeSchemeText(item.State)}`;
    if (!lookup.has(key)) lookup.set(key, getEligibilityCriteria(item));
  }

  for (const row of existingRows || []) {
    if ((row.eligibility_criteria || '').trim()) continue;
    const key = `${normalizeSchemeText(row.scheme_name)}||${normalizeSchemeText(row.state)}`;
    const criteria = lookup.get(key);
    if (!criteria) continue;
    const { error: updateErr } = await supabase
      .from('schemes')
      .update({ eligibility_criteria: criteria })
      .eq('id', row.id);
    if (updateErr) {
      console.warn(`Failed backfilling eligibility_criteria for scheme id=${row.id}:`, updateErr.message);
    }
  }
}

async function seedHelpdesk(helpdeskData) {
  const { data, error } = await supabase.from('helpdesk').select('id').limit(1);
  if (error) throw new Error(`Failed checking helpdesk table: ${error.message}`);
  if (data && data.length > 0) return; // Already seeded

  const formatted = helpdeskData.map(item => ({
    title: item.title || '',
    description: item.description || '',
    phone: item.contact?.phone || '',
    email: item.contact?.email || '',
    links: item.links || '',
    state: item.state || ''
  }));
  const { error: insertError } = await supabase.from('helpdesk').insert(formatted);
  if (insertError) throw new Error(`Failed seeding helpdesk: ${insertError.message}`);
}

module.exports = { supabase, seedSchemes, seedHelpdesk };

