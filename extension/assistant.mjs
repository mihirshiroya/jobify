export function platform(host) {
  const sites = {
    'myworkdayjobs.com': 'Workday', 'myworkdaysite.com': 'Workday',
    'greenhouse.io': 'Greenhouse', 'lever.co': 'Lever', 'ashbyhq.com': 'Ashby',
    'smartrecruiters.com': 'SmartRecruiters', 'workable.com': 'Workable',
  };
  const match = Object.keys(sites).find(domain => host === domain || host.endsWith('.' + domain));
  return sites[match] || 'Other';
}

export function profileValue(label, profile, skills) {
  const values = {
    'first name': profile.firstName, 'given name': profile.firstName,
    'last name': profile.lastName, surname: profile.lastName, 'family name': profile.lastName,
    'full name': [profile.firstName, profile.lastName].filter(Boolean).join(' '),
    email: profile.email, 'email address': profile.email, phone: profile.phone,
    'phone number': profile.phone, 'mobile number': profile.phone,
    location: profile.location, 'current location': profile.location,
    designation: profile.designation, 'current title': profile.designation,
    'years of experience': profile.experience, 'notice period': profile.notice,
    'expected salary': profile.salary, 'salary expectations': profile.salary,
    linkedin: profile.linkedin, 'linkedin profile': profile.linkedin,
    github: profile.github, portfolio: profile.portfolio, skills: skills.join(', '),
  };
  const key = label.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()
    .replace(/[_-]/g, ' ').replace(/\b(url|required)\b|[*:()]/g, '').replace(/\s+/g, ' ').trim();
  return Object.hasOwn(values, key) ? values[key] : undefined;
}

// Injected in the isolated world of the current main document. Read labels, never field values.
export function careerPage(action, updates = []) {
  const elements = Array.from(document.querySelectorAll('input,textarea'));
  const fields = [];
  // Keep the injected function self-contained. Explicit visible labels take priority.
  const host = document.location?.hostname || '';
  const on = domain => host === domain || host.endsWith('.' + domain);
  function fallback(element) {
    const hints = { 'given-name':'First name', 'family-name':'Last name', name:'Full name',
      'email':'Email', 'tel':'Phone', 'organization-title':'Current title' };
    const hint=element.autocomplete?.split(' ').at(-1);
    if (Object.hasOwn(hints,hint)) return hints[hint];
    const key = element.name || element.id || '';
    if (on('myworkdayjobs.com') || on('myworkdaysite.com')) {
      const id = element.getAttribute('data-automation-id') || key;
      const names = { legalNameSection_firstName:'First name', legalNameSection_lastName:'Last name',
        emailAddress:'Email', phoneNumber:'Phone' };
      if (Object.hasOwn(names,id)) return names[id];
    }
    if (on('greenhouse.io')) return key.replace(/^job_application\[([a-z_]+)\]$/, '$1');
    if (on('lever.co')) {
      const names = {name:'Full name','urls[LinkedIn]':'LinkedIn','urls[GitHub]':'GitHub','urls[Portfolio]':'Portfolio'};
      if (Object.hasOwn(names,key)) return names[key];
    }
    return key;
  }
  let count = 0;
  elements.forEach((element, index) => {
    if (!['text','email','url','tel','number','textarea','file'].includes(element.type) ||
        element.disabled || element.readOnly || element.value || !element.getClientRects().length ||
        element.closest('[hidden],[inert],[aria-hidden="true"]') ||
        ['hidden','collapse'].includes(getComputedStyle(element).visibility) ||
        Number(getComputedStyle(element).opacity) === 0 ||
        /password|one-time-code|cc-/.test(element.autocomplete)) return;
    const label = (element.labels?.[0]?.innerText || element.getAttribute('aria-label') ||
      element.placeholder || fallback(element) || '').trim().slice(0,100);
    if (!label) return;
    const type = element.type;
    if (type === 'file' && !/résumé|resume|\bcv\b/i.test(label)) return;
    if (action === 'scan') {
      fields.push({ index, label, type });
      return;
    }
    const update = updates.find(u => u.index === index && u.label === label && u.type === type);
    if (!update) return;
    if (type === 'file') {
      const data = Uint8Array.from(atob(update.base64), c => c.charCodeAt(0));
      const transfer = new DataTransfer();
      transfer.items.add(new File([data], update.name, { type: update.mime }));
      element.files = transfer.files;
    } else {
      const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), 'value').set;
      setter.call(element, update.value);
    }
    element.dispatchEvent(new Event('input', { bubbles: true }));
    element.dispatchEvent(new Event('change', { bubbles: true }));
    if (element.value) count++;
  });
  if (action !== 'scan') return count;
  const text = selector => document.querySelector(selector)?.innerText?.trim().slice(0,200) || '';
  return { fields, title: text('[data-automation-id="jobPostingHeader"],.posting-headline h2,.app-title,h1'),
    company: text('[itemprop="hiringOrganization"],.company-name,[data-automation-id="companyName"]') };
}
