# Time2Plan

Version **1.2.0**.

A local React activity planner with quarter-hour scheduling, overlapping activities,
IndexedDB autosaving, JSON backup/restore, and offline reopening after preparation.
Inspired by When2meet's time-grid interaction. 

## Using the calendar

Choose a week with Previous Week, Today, Next Week, or the date picker. In Add
mode, drag over time, enter a name, and save. Click an activity name to edit it or
drag its start/end handles. Exact times appear in the selection summary.

In Erase mode, select an activity by name, then drag over its date to trim, split,
or remove its time. Other overlapping activities stay unchanged. Resize handles
are available in Add mode so they do not interfere with erasing.

To cross midnight, hold the pointer while scrolling from late time on one date
to early time on its neighbor (or reverse). Show boundary days exposes the
previous Sunday and following Monday. A selection creates two dated entries.
Dates from 0001-01-01 through 9999-12-31 are supported.

## Update logs

- v1.0.0
    - Base version
- v1.1.0 
    - Activities now take up remaining width when no overlapping time slot
    - Move calendar display to right-align 
    - Display more timeslots at once 
    - Default scroller to display starting at 8am
    - Remove calendar heading
- v1.2.0
    - Cancel activity selection when selecting a new time slot
    - Share calendar snapshots through links, with independent editable local copies
    - Display Copy new sharing link when edits make a previously copied link outdated
    - Add snapshot service deployment configuration and sharing/offline checks
