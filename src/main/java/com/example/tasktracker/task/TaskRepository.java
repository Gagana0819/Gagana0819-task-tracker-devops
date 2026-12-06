package com.example.tasktracker.task;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.transaction.annotation.Transactional;

/**
 * Spring Data generates the implementation at startup:
 * findAll(), findById(), save(), delete() and more, with no SQL written by hand.
 */
public interface TaskRepository extends JpaRepository<Task, Long> {

    /** Spring Data builds this from the name: delete every task where done = true. Returns how many. */
    @Transactional
    long deleteByDoneTrue();
}
