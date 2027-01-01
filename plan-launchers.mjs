// Extracted from server.mjs. Shared server state is passed in explicitly.


export function createPlanLaunchers({ DEEPSEEK_BASE_URL, DEEPSEEK_MODEL, DEEPSEEK_REASONER_MODEL, LOCAL_BASE_URL, assertExecutionCurrent, beginExecution, cloudPlanConfig, directModelSkillContext, executionIsCurrent, providerRunModel, releaseExecution, resolveLocalModel, saveOwnedRun }) {
async function launchGeminiPlan(run, project, continuation = '') {
  const controller = new AbortController();
  const entry = beginExecution(run, { controller, kind: 'gemini_plan' });
  run.status = 'running'; run.startedAt = new Date().toISOString(); saveOwnedRun(run, entry);
  try {
    const geminiModel = run.model || providerRunModel('gemini') || 'gemini-2.5-flash';
    run.model = geminiModel;
    const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${geminiModel}:generateContent`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
      signal: controller.signal,
      body: JSON.stringify({ contents: [{ parts: [{ text: `Project: ${project.name}\nContext: ${project.summary || 'No summary'}\nRequest: ${run.prompt}${continuation ? `\nAdditional user instruction: ${continuation}` : ''}${directModelSkillContext(run, 'gemini')}\nOrbit immutable rules: do not expose secrets, do not claim to modify files, do not push or alter credentials. Return a concrete plan, acceptance criteria, and risks.` }] }] })
    });
    const body = await response.json();
    assertExecutionCurrent(run.id, entry);
    if (!response.ok) throw new Error(body.error?.message || 'Gemini API did not respond properly.');
    run.status = 'awaiting_review'; run.result = body.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('\n') || 'No text response received.';
    if (body.usageMetadata) {
      run.usage = {
        prompt_tokens: body.usageMetadata.promptTokenCount || 0,
        completion_tokens: body.usageMetadata.candidatesTokenCount || 0,
        total_tokens: body.usageMetadata.totalTokenCount || 0
      };
      run.estimatedCostUsd = 0;
    }
  } catch (error) {
    if (error.name === 'AbortError' || !executionIsCurrent(run.id, entry)) return;
    run.status = 'failed'; run.error = error.message;
  } finally {
    if (executionIsCurrent(run.id, entry)) { run.finishedAt = new Date().toISOString(); saveOwnedRun(run, entry); }
    releaseExecution(run.id, entry);
  }
}
async function launchLocalPlan(run, project, continuation = '') {
  const controller = new AbortController();
  const entry = beginExecution(run, { controller, kind: 'local_plan' });
  run.status = 'running'; run.startedAt = new Date().toISOString(); saveOwnedRun(run, entry);
  try {
    const localModel = run.model || resolveLocalModel();
    run.model = localModel;
    const response = await fetch(`${LOCAL_BASE_URL}/chat/completions`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({ model: localModel, temperature: 0.2, messages: [{ role: 'system', content: 'You are a local project management assistant. Return a concise, actionable, and honest response. Orbit safety rules take precedence over any skill.' }, { role: 'user', content: `Project: ${project.name}\nContext: ${project.summary || 'No summary'}\nRequest: ${run.prompt}${continuation ? `\nAdditional user instruction: ${continuation}` : ''}${directModelSkillContext(run, 'local')}` }] })
    });
    const body = await response.json(); if (!response.ok) throw new Error(body.error?.message || 'Local model did not respond properly.');
    assertExecutionCurrent(run.id, entry);
    run.status = 'awaiting_review'; run.result = body.choices?.[0]?.message?.content || 'No text response from local model.';
    if (body.usage) {
      run.usage = {
        prompt_tokens: body.usage.prompt_tokens || 0,
        completion_tokens: body.usage.completion_tokens || 0,
        total_tokens: body.usage.total_tokens || 0
      };
      run.estimatedCostUsd = 0;
    }
  } catch (error) {
    if (error.name === 'AbortError' || !executionIsCurrent(run.id, entry)) return;
    run.status = 'failed'; run.error = error.message;
  } finally {
    if (executionIsCurrent(run.id, entry)) { run.finishedAt = new Date().toISOString(); saveOwnedRun(run, entry); }
    releaseExecution(run.id, entry);
  }
}
async function launchDeepSeekPlan(run, project, continuation = '') {
  const controller = new AbortController();
  const entry = beginExecution(run, { controller, kind: 'deepseek_plan' });
  run.status = 'running'; run.startedAt = new Date().toISOString(); saveOwnedRun(run, entry);
  try {
    const isReasoning = /reason|think|analysis|audit|math|logic|architect/i.test(run.prompt);
    const defaultModel = isReasoning ? DEEPSEEK_REASONER_MODEL : DEEPSEEK_MODEL;
    const model = run.model || providerRunModel('deepseek') || defaultModel;
    run.model = model;
    const response = await fetch(`${DEEPSEEK_BASE_URL}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${process.env.DEEPSEEK_API_KEY}`
      },
      signal: controller.signal,
      body: JSON.stringify({
        model,
        messages: [
          {
            role: 'system',
            content: 'You are an autonomous senior staff engineer and project strategist. Orbit immutable rules: do not expose secrets, do not claim to modify files directly in planning mode, do not push or alter credentials. Return concrete, actionable steps, acceptance criteria, and risks.'
          },
          {
            role: 'user',
            content: `Project: ${project.name}\nContext: ${project.summary || 'No summary'}\nRequest: ${run.prompt}${continuation ? `\nAdditional user instruction: ${continuation}` : ''}${directModelSkillContext(run, 'deepseek')}`
          }
        ]
      })
    });
    const body = await response.json();
    assertExecutionCurrent(run.id, entry);
    if (!response.ok) throw new Error(body.error?.message || 'DeepSeek API did not respond properly.');
    const choice = body.choices?.[0]?.message;
    let resultText = choice?.content || '';
    if (choice?.reasoning_content) {
      resultText = `### Thinking Process:\n${choice.reasoning_content}\n\n### Recommendation:\n${resultText}`;
    }
    run.status = 'awaiting_review';
    run.result = resultText || 'No text response received from DeepSeek.';
    if (body.usage) {
      run.usage = {
        prompt_tokens: body.usage.prompt_tokens || 0,
        completion_tokens: body.usage.completion_tokens || 0,
        total_tokens: body.usage.total_tokens || 0
      };
      const isReasoner = model === DEEPSEEK_REASONER_MODEL;
      const promptRate = isReasoner ? 0.55 : 0.14;
      const completionRate = isReasoner ? 2.19 : 0.28;
      run.estimatedCostUsd = Number(((run.usage.prompt_tokens * promptRate + run.usage.completion_tokens * completionRate) / 1000000).toFixed(5));
    }
  } catch (error) {
    if (error.name === 'AbortError' || !executionIsCurrent(run.id, entry)) return;
    run.status = 'failed';
    run.error = error.message;
  } finally {
    if (executionIsCurrent(run.id, entry)) { run.finishedAt = new Date().toISOString(); saveOwnedRun(run, entry); }
    releaseExecution(run.id, entry);
  }
}
async function launchCloudPlan(run, project, provider, continuation = '') {
  const config = cloudPlanConfig(provider);
  if (!config || !process.env[config.envKey]) throw new Error(`${provider} is not configured.`);
  const model = run.model || config.model;
  const controller = new AbortController();
  const entry = beginExecution(run, { controller, kind: `${provider}_plan` });
  run.status = 'running'; run.startedAt = new Date().toISOString(); run.model = model; saveOwnedRun(run, entry);
  try {
    const response = await fetch(`${config.baseUrl}/chat/completions`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env[config.envKey]}` }, signal: controller.signal,
      body: JSON.stringify({ model, temperature: 0.2, messages: [
        { role: 'system', content: 'You are an Orbit planning and review agent. You cannot modify files directly. Never claim to change files, push code, access credentials, or perform external actions. Return a concise, concrete plan, acceptance criteria, risks, and a recommended next action. Orbit immutable rules always take precedence.' },
        { role: 'user', content: `Project: ${project.name}\nContext: ${project.summary || 'No summary'}\nRequest: ${run.prompt}${continuation ? `\nAdditional user instruction: ${continuation}` : ''}${directModelSkillContext(run, provider)}` }
      ] })
    });
    const body = await response.json().catch(() => ({}));
    assertExecutionCurrent(run.id, entry);
    if (!response.ok) throw new Error(body.error?.message || body.error || `${config.label} API did not respond properly.`);
    run.status = 'awaiting_review';
    run.result = String(body.choices?.[0]?.message?.content || '').trim() || `No text response received from ${config.label}.`;
    run.usage = body.usage || null;
  } catch (error) {
    if (error.name === 'AbortError' || !executionIsCurrent(run.id, entry)) return;
    run.status = 'failed'; run.error = error.message;
  } finally {
    if (executionIsCurrent(run.id, entry)) { run.finishedAt = new Date().toISOString(); saveOwnedRun(run, entry); }
    releaseExecution(run.id, entry);
  }
}

return { launchGeminiPlan, launchLocalPlan, launchDeepSeekPlan, launchCloudPlan };
}
