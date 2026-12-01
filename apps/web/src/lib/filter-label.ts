export function filterLabel({
  name,
  pluralName,
  chosen,
  selectedCount = chosen.length,
}: {
  name: string;
  pluralName: string;
  chosen: readonly string[];
  selectedCount?: number;
}) {
  const accessibleName = `Filter by ${pluralName}`;
  if (selectedCount === 0) {
    return { allText: `All ${pluralName}`, accessibleName };
  }

  if (chosen.length === 0) {
    const selection = `${selectedCount} selected`;
    return {
      names: `${name}: ${selection}`,
      accessibleName: `${accessibleName}: ${selection}`,
    };
  }

  const visibleNames = chosen.slice(0, 2);
  const remainingCount = selectedCount - visibleNames.length;
  const unnamedCount = selectedCount - chosen.length;
  const fullSelection = [...chosen];
  if (unnamedCount > 0) {
    fullSelection.push(`${unnamedCount} more selected`);
  }

  return {
    names: `${name}: ${visibleNames.join(", ")}`,
    more:
      remainingCount > 0
        ? `+${remainingCount} ${remainingCount === 1 ? "other" : "others"}`
        : undefined,
    accessibleName: `${accessibleName}: ${fullSelection.join(", ")}`,
  };
}
