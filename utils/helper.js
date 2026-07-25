const splitGenotype = (genotype) => genotype.split("");

/**
 * Compute Punnett square percentages for two genotypes.
 * Returns an object like { AA: 50, AS: 50 } or { AS: 50, SS: 50 }, etc.
 */
const computePunnettSquare = (parent1, parent2) => {
  const alleles1 = splitGenotype(parent1);
  const alleles2 = splitGenotype(parent2);
  const counts = {};

  for (const a1 of alleles1) {
    for (const a2 of alleles2) {
      // Normalize so 'AS' and 'SA' both become 'AS'
      const child = [a1, a2].sort().join("");
      counts[child] = (counts[child] || 0) + 1;
    }
  }

  const total = alleles1.length * alleles2.length;
  const percentages = {};
  for (const key in counts) {
    percentages[key] = (counts[key] / total) * 100;
  }

  return percentages;
};

/**
 * Generate a human-readable risk message based on Punnett square results.
 */
const generateRiskMessage = (percentages) => {
  const ss = percentages["SS"] || 0;
  const as = percentages["AS"] || 0;

  if (ss === 100) {
    return "All offspring will have sickle cell disease (SS). Immediate specialist consultation is strongly recommended.";
  }
  if (ss >= 50) {
    return `High risk: ${ss}% chance of sickle cell disease (SS) and ${as}% chance of sickle cell trait (AS) per pregnancy. Urgent genetic counseling is recommended.`;
  }
  if (ss === 25) {
    return `Moderate risk: 25% chance of sickle cell disease (SS) and ${as}% chance of sickle cell trait (AS) per pregnancy. Genetic counseling is strongly recommended.`;
  }
  if (as > 0 && ss === 0) {
    return `Low risk: No chance of sickle cell disease. ${as}% chance of sickle cell trait (AS) carrier per pregnancy. Routine follow-up is advised.`;
  }
  return "No risk of sickle cell disease or trait in offspring. Routine prenatal care is sufficient.";
};

export { computePunnettSquare, generateRiskMessage };
