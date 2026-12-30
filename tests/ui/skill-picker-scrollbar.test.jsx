import { act, fireEvent, render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { SkillPicker } from '../../src/components/SkillPicker.jsx';

const skills = Array.from({ length: 80 }, (_, i) => ({
  id: `scroll-${i}`, name: `滚动技能${i}`, type: '火', category: 'physical', basePower: 80, cost: 2,
}));
function setup(selected = skills[0]) {
  const onSelect = vi.fn();
  render(<><SkillPicker ariaLabel="拖动验收" selected={selected} skills={skills} onSelect={onSelect} /><button>外部控件</button></>);
  const input = screen.getByRole('combobox');
  act(() => input.focus());
  return { input, onSelect, list: screen.getByRole('listbox') };
}

test('clearing a typed query does not remove the equipped skill and Escape restores its label', () => {
  const { input, onSelect } = setup(skills[3]);
  fireEvent.change(input, { target: { value: 'zzzzz' } });
  fireEvent.click(screen.getByRole('button', { name: '清空拖动验收搜索' }));
  expect(input).toHaveValue('');
  expect(onSelect).not.toHaveBeenCalled();
  fireEvent.keyDown(input, { key: 'Escape' });
  expect(input).toHaveValue(skills[3].name);
  fireEvent.click(screen.getByRole('button', { name: '清空拖动验收' }));
  expect(onSelect).toHaveBeenCalledWith(null);
});

test('opening a skill and pressing Enter keeps the equipped option, including virtual rows', () => {
  const { input, onSelect } = setup(skills[62]);
  fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
  expect(onSelect).not.toHaveBeenCalled();
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(onSelect).toHaveBeenCalledWith(skills[62].id);
  fireEvent.click(input);
  expect(input).toHaveAttribute('aria-expanded', 'true');
});

test('native scrollbar may focus the list without closing it or cancelling mouse down', () => {
  const { input, list, onSelect } = setup();
  expect(list).toHaveAttribute('tabindex', '-1');
  act(() => list.focus());
  expect(input).toHaveAttribute('aria-expanded', 'true');
  expect(fireEvent.mouseDown(list, { button: 0, cancelable: true })).toBe(true);
  list.scrollTop = 1260;
  fireEvent.scroll(list);
  fireEvent.mouseUp(list);
  expect(screen.getByRole('listbox')).toBe(list);
  expect(list.scrollTop).toBeGreaterThan(1000);
  expect(onSelect).not.toHaveBeenCalled();
});

test('keyboard selection still works after a scrollbar focused the list and returns input focus', () => {
  const { input, list, onSelect } = setup();
  act(() => list.focus());
  list.scrollTop = 420;
  fireEvent.scroll(list);
  fireEvent.keyDown(list, { key: 'ArrowDown' });
  fireEvent.keyDown(list, { key: 'Enter' });
  expect(onSelect).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  expect(input).toHaveFocus();
});

test('moving focus outside still closes suggestions', () => {
  const { list } = setup();
  act(() => list.focus());
  act(() => screen.getByRole('button', { name: '外部控件' }).focus());
  expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
});

test('a mouse-selected option after scrollbar focus commits exactly once', () => {
  const { input, list, onSelect } = setup();
  act(() => list.focus());
  const option = screen.getByRole('option', { name: /滚动技能2 物理/ });
  fireEvent.mouseDown(option);
  fireEvent.click(option);
  expect(onSelect).toHaveBeenCalledExactlyOnceWith('scroll-2');
  expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  expect(input).toHaveFocus();
});

test('search keeps ordinary learnable skills before bloodline-only and unlearnable skills', () => {
  const onSelect = vi.fn();
  const entries = [
    { id: 'other', name: '测试不可学', learnable: false, bloodlineSkill: true },
    { id: 'blood-one', name: '测试血脉甲', learnable: true, bloodlineSkill: true },
    { id: 'ordinary', name: '测试自学', learnable: true },
    { id: 'blood-two', name: '测试血脉乙', learnable: true, bloodlineSkill: true },
    { id: 'unspecified', name: '测试普通候选' },
    { id: 'stone', name: '测试技能石', learnable: true },
  ];
  render(<SkillPicker ariaLabel="排序验收" skills={entries} onSelect={onSelect} />);
  const input = screen.getByRole('combobox', { name: '排序验收' });
  fireEvent.change(input, { target: { value: '测试' } });
  expect(screen.getAllByRole('option').map(option => option.querySelector('strong').textContent))
    .toEqual(['测试自学', '测试普通候选', '测试技能石', '测试血脉甲', '测试血脉乙', '测试不可学']);
  fireEvent.keyDown(input, { key: 'Home' });
  for (let index = 0; index < 3; index += 1) fireEvent.keyDown(input, { key: 'ArrowDown' });
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(onSelect).toHaveBeenCalledExactlyOnceWith('blood-one');
});

test('marks a ranked-only ban in search and the equipped slot without blocking theory selection', () => {
  const onSelect = vi.fn();
  const skill = { ...skills[0], learnable: true };
  const ranked = { ...skill, rankedBanned: true };
  const { rerender } = render(<SkillPicker ariaLabel="技能" skills={[ranked]} onSelect={onSelect} />);
  const input = screen.getByRole('combobox');
  fireEvent.change(input, { target: { value: skill.name } });
  const option = screen.getByRole('option');
  expect(option).toHaveTextContent('排位禁用');
  expect(option).not.toHaveTextContent('可学习');
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(onSelect).toHaveBeenCalledExactlyOnceWith(skill.id);

  // Equipped entries can come from the original catalog, not the per-spirit picker choices.
  rerender(<SkillPicker ariaLabel="技能" selected={skill} skills={[ranked]} onSelect={onSelect} />);
  expect(input).toHaveAccessibleDescription('排位禁用');
  rerender(<SkillPicker ariaLabel="技能" selected={skill} skills={[skill]} onSelect={onSelect} />);
  expect(screen.queryByText('排位禁用')).not.toBeInTheDocument();
});

test('S6 待确认技能保留已公布类别、威力和零能耗，不重复显示待确认', () => {
  const entries = [
    { category: 'magical', basePower: null, cost: null },
    { category: 'physical', basePower: null, cost: 0 },
    { category: 'physical', basePower: 75, cost: null },
    { category: 'status', basePower: null, cost: null },
    { name: '怨灵', category: 'physical', basePower: 120, cost: null },
    { name: '占星术', category: 'magical', basePower: null, cost: null },
  ].map((entry, i) => ({ ...skills[i], ...entry, introducedSeason: 'S6', calculationStatus: 'pending-skill-data' }));
  render(<SkillPicker ariaLabel="技能" skills={entries} onSelect={vi.fn()} />);
  fireEvent.focus(screen.getByRole('combobox'));
  const options = screen.getAllByRole('option');
  expect(options[0]).toHaveTextContent(/魔法.*威力\/能耗待确认/);
  expect(options[1]).toHaveTextContent(/物理.*威 待确认 · 耗 0/);
  expect(options[2]).toHaveTextContent(/威 75 · 耗 待确认/);
  expect(options[3]).toHaveTextContent(/状态.*耗 待确认/);
  for (const option of options.slice(0, 4)) expect(option.textContent.match(/待确认/g)).toHaveLength(1);
  expect(options[4]).toHaveTextContent(/威 120 · 耗 动态/);
  expect(options[5]).toHaveTextContent(/威力\/能耗随机/);
});
