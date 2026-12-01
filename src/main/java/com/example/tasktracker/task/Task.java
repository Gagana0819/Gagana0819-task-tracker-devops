package com.example.tasktracker.task;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.PrePersist;
import java.time.Instant;
import java.time.LocalDate;

/**
 * A single to-do item. JPA maps this class to a "task" table in the database.
 *
 * notes, priority and dueDate were added later. They are nullable columns, so Hibernate
 * can add them to an existing table that already has rows.
 */
@Entity
public class Task {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY) // the database assigns the id
    private Long id;

    @Column(nullable = false)
    private String title;

    private boolean done;

    @Column(length = 2000)
    private String notes;

    @Enumerated(EnumType.STRING)
    @Column(length = 10)
    private Priority priority;

    private LocalDate dueDate;

    private Instant createdAt;

    /** JPA needs a no-argument constructor to create objects from database rows. */
    protected Task() {
    }

    public Task(String title, boolean done, String notes, Priority priority, LocalDate dueDate) {
        this.title = title;
        this.done = done;
        this.notes = notes;
        this.priority = priority;
        this.dueDate = dueDate;
    }

    /** Runs automatically right before the first INSERT. */
    @PrePersist
    void onCreate() {
        this.createdAt = Instant.now();
    }

    public Long getId() {
        return id;
    }

    public String getTitle() {
        return title;
    }

    public void setTitle(String title) {
        this.title = title;
    }

    public boolean isDone() {
        return done;
    }

    public void setDone(boolean done) {
        this.done = done;
    }

    public String getNotes() {
        return notes;
    }

    public void setNotes(String notes) {
        this.notes = notes;
    }

    /** Rows created before priorities existed have null here; treat them as MEDIUM. */
    public Priority getPriority() {
        return priority == null ? Priority.MEDIUM : priority;
    }

    public void setPriority(Priority priority) {
        this.priority = priority;
    }

    public LocalDate getDueDate() {
        return dueDate;
    }

    public void setDueDate(LocalDate dueDate) {
        this.dueDate = dueDate;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }
}
