import { describe, expect, it } from 'vitest';
import { PDFDict, PDFDocument, PDFName } from 'pdf-lib';
import { printCopy } from '../src/core/print-copy.js';

const n = PDFName.of;

describe('the copy that is printed', () => {
  it('is the PDF itself when there is nothing to settle', async () => {
    const doc = await PDFDocument.create();
    doc.addPage().drawText('x');
    const bytes = await doc.save();
    expect(await printCopy(bytes)).toBe(bytes);
  });

  it('has its fields drawn in and leaves out what does not print', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage();
    for (const [name, flags] of [
      ['printed', 4],
      ['screen', 0],
    ]) {
      const field = doc.getForm().createTextField(name);
      field.setText(name);
      field.addToPage(page);
      field.acroField.getWidgets()[0].dict.set(n('F'), doc.context.obj(flags));
    }
    const copy = await PDFDocument.load(await printCopy(await doc.save()));
    expect(copy.getForm().getFields()).toHaveLength(0);
    const layers = copy.catalog.lookup(n('OCProperties'), PDFDict);
    // The screen-only field is in a layer of its own, switched off.
    expect(layers.lookup(n('D')).lookup(n('OFF')).size()).toBe(1);
  });

  it('follows the layers chosen, whatever they say of themselves', async () => {
    const doc = await PDFDocument.create();
    doc.addPage();
    const { context } = doc;
    const layer = (Name, state) =>
      context.register(context.obj({ Type: 'OCG', Name, Usage: { Print: { PrintState: state } } }));
    const groups = [layer('a', 'ON'), layer('b', 'OFF'), layer('c', 'OFF')];
    doc.catalog.set(n('OCProperties'), context.obj({ OCGs: groups, D: { OFF: groups } }));
    const choice = { [`${groups[0].objectNumber}R`]: false, [`${groups[1].objectNumber}R`]: true };
    const copy = await PDFDocument.load(
      await printCopy(await doc.save(), { visible: (id) => choice[id] }),
    );
    const settled = copy.catalog.lookup(n('OCProperties'), PDFDict);
    const off = settled.lookup(n('D')).lookup(n('OFF')).asArray();
    expect(off.map(String)).toEqual([groups[0], groups[2]].map(String));
    for (const ref of off) expect(copy.context.lookup(ref).has(n('Usage'))).toBe(false);
  });
});
