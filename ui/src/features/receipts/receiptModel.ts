type Any = Record<string, any>;

export function newReceipt() {
  return {
    draftKey: crypto.randomUUID(),
    data: {
      supplier: '',
      cui: null,
      invoice: '',
      date: new Date().toISOString().slice(0, 10),
      country: 'RO',
      documentType: 'Receipt',
      hasCompanyCui: null,
      supplierConfirmed: false,
      category: '',
      description: '',
      payment: 'Personal',
      cardId: null,
      costCenter: '',
      project: '',
      amount: 0,
      currency: 'RON',
      taxCurrency: 'RON',
      taxes: [],
    },
  };
}

export function receiptWithSource(editing: Any, r: Any, detail: Any) {
  const group = detail.sourceGroups?.find((g: Any) =>
    editing.sourceGroupId ? g.id === editing.sourceGroupId : !!editing.id && g.expenseId === editing.id);
  const attachment = r.attachments?.find(
    (a: Any) =>
      !a.archived &&
      (group
        ? a.id === group.bundleId
        : editing.id && JSON.parse(a.coveredLines || '[]').includes(editing.id)),
  );
  const regions = group ? JSON.parse(group.regions) : [];
  const sourceOriginal =
    editing.sourceOriginal ||
    (attachment
      ? {
          ...attachment,
          reportId: r.id,
          url:
            '/api/report-attachments/' +
            attachment.id +
            (attachment.mime === 'application/pdf' ? '#page=' + (regions[0]?.page || 1) : ''),
          previewUrl:
            attachment.mime === 'image/heic'
              ? '/api/reports/' + r.id + '/documents/' + attachment.id + '/preview'
              : null,
        }
      : null);
  return {
    ...editing,
    reportId: r.id,
    sourceOriginal,
    sourceAttachmentId: editing.sourceAttachmentId || group?.bundleId,
    sourceGroupId: editing.sourceGroupId || group?.id,
    countedIntake: editing.countedIntake || attachment?.receiptMode === 'Counted',
    manualCountSlot: editing.manualCountSlot || group?.manualCountSlot,
    ocrCandidate:
      (group
        ? {
            ...editing.ocrCandidate,
            id: group.id,
            fields: JSON.parse(group.fields),
            taxes: JSON.parse(group.taxes),
            regions,
            pages: Array.from(new Set(regions.map((v: Any) => v.page))),
          }
        : editing.ocrCandidate),
  };
}
