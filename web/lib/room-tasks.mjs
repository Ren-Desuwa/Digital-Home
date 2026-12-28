// Which chore actions a room card offers. These mirror the server rules in
// lib/household.mjs (tasks/complete and tasks/review), so the card never shows
// a button the API would refuse. The server stays the authority.
export function roomTaskActions(task, user, today) {
  const parent = user?.role === 'parent';
  return {
    canComplete: Boolean(user) && (parent || task.assigneeId === user.id) && task.status === 'open' && task.date <= today,
    canReview: Boolean(user) && parent && task.status === 'pending',
  };
}

// The message the Chores tab shows after the same action.
export function completeMessage(assignee) {
  return assignee?.requireApproval ? 'Submitted for approval.' : 'Nice work. Task completed!';
}
