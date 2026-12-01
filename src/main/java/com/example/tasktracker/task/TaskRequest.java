package com.example.tasktracker.task;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.time.LocalDate;

/**
 * The JSON body clients send to create or update a task, e.g.
 * {"title":"Learn Docker","done":false,"notes":"Read chapter 2","priority":"HIGH","dueDate":"2026-12-24"}.
 * Only "title" is required. Missing "done" means false, missing "priority" means MEDIUM.
 */
public record TaskRequest(
        @NotBlank @Size(max = 200) String title,
        Boolean done,
        @Size(max = 2000) String notes,
        Priority priority,
        LocalDate dueDate) {

    boolean isDone() {
        return Boolean.TRUE.equals(done);
    }

    /** Empty or whitespace-only notes are stored as "no notes". */
    String cleanNotes() {
        return notes == null || notes.isBlank() ? null : notes.strip();
    }

    Priority priorityOrDefault() {
        return priority == null ? Priority.MEDIUM : priority;
    }
}
