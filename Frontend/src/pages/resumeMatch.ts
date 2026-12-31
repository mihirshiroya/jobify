export type Candidate = {
  title: string;
  versionId: string;
  version: number;
  active: boolean;
  isDefault: boolean;
  skills: string;
  targetRole: string;
};

// Supplement explicit source tags for providers that only supply prose.
// Keep the vocabulary independent of the user's resumes to avoid inflating scores.
const keywords = [
  'JavaScript', 'TypeScript', 'React', 'Vue', 'Angular', 'Redux', 'HTML', 'CSS',
  'Tailwind', 'Node.js', 'Express', 'Python', 'Django', 'Flask', 'FastAPI',
  'Java', 'Spring', 'C#', '.NET', 'C++', 'Ruby', 'Rust', 'Kotlin', 'Swift',
  'SQL', 'PostgreSQL', 'MySQL', 'Redis', 'MongoDB', 'Kafka', 'Docker',
  'Kubernetes', 'AWS', 'Azure', 'GCP', 'Git', 'Linux', 'Terraform', 'GraphQL',
  'Machine learning', 'PyTorch', 'TensorFlow', 'LLM', 'RAG', 'LangChain',
  'Salesforce', 'Tableau', 'Excel', 'Power BI', 'Figma', 'Sketch', 'UX research',
  'Product management', 'Project management', 'Copywriting', 'SEO', 'Accounting',
];

function normalize(value: string) {
  return value.toLowerCase()
    .replace(/\b(react|vue|express)\.?js\b/g, '$1')
    .replace(/\bnode\.?js\b/g, 'node.js')
    .replace(/\bpostgres\b/g, 'postgresql')
    .replace(/\bllms\b/g, 'llm')
    .replace(/\b(js|ts)\b/g, token => token === 'js' ? 'javascript' : 'typescript')
    .replace(/\.(?![a-z])/g, ' ')
    .replace(/[^\p{L}\d+#.]+/gu, ' ')
    .trim();
}

function contains(text: string, term: string) {
  return (' ' + text + ' ').includes(' ' + term + ' ');
}

export function rankResumes(title: string, description: string, tags: string[], candidates: Candidate[]) {
  const job = normalize(title + ' ' + description);
  const terms = new Map<string, string>();
  for (const label of [...tags.slice(0, 100), ...keywords]) {
    const term = normalize(label);
    if (term && (tags.includes(label) || contains(job, term))) terms.set(term, label);
  }
  if (!terms.size) return [];
  const role = normalize(title);
  return candidates.filter(c => c.active).map(candidate => {
    const text = normalize(candidate.skills || '');
    const matched: string[] = [];
    const missing: string[] = [];
    for (const [term, label] of terms)
      (contains(text, term) ? matched : missing).push(label);
    const target = normalize(candidate.targetRole || '');
    return {
      candidate, matched, missing,
      score: Math.round(100 * matched.length / terms.size),
      roleMatch: !!target && contains(role, target),
    };
  }).sort((a, b) =>
    b.matched.length - a.matched.length ||
    Number(b.roleMatch) - Number(a.roleMatch) ||
    Number(b.candidate.isDefault) - Number(a.candidate.isDefault)
  );
}
