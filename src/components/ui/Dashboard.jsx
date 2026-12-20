import React, { useEffect, useState, useCallback } from 'react';
import { Link, useLocation } from 'react-router-dom';
import axios from 'axios';
import './Dashboard.css';
import Details from './HTMLdetails';
import ReviewModal from '../ReviewModal';
import Inbox from './Inbox';

const Dashboard = () => {
  const [userData, setUserData] = useState(null);
  const [enrolledCourses, setEnrolledCourses] = useState([]);
  const [courseIndex, setCourseIndex] = useState(0);
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [showPopup, setShowPopup] = useState(false);
  const [selectedCourse, setSelectedCourse] = useState(null);
  const [loading, setLoading] = useState(true);
  const [showReviewModal, setShowReviewModal] = useState(false);
  const [reviewCourse, setReviewCourse] = useState(null);
  const [calendarDate, setCalendarDate] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const location = useLocation();

  const coursesPerPage = 3;

  // Calendar derived values
  const calendarYear = calendarDate.getFullYear();
  const calendarMonth = calendarDate.getMonth();
  const calendarMonthNames = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ];
  const calendarMonthName = calendarMonthNames[calendarMonth];

  // Calculate calendar cells
  const getCalendarCells = () => {
    const firstDayOfMonth = new Date(calendarYear, calendarMonth, 1).getDay();
    const daysInMonth = new Date(calendarYear, calendarMonth + 1, 0).getDate();

    const cells = [];

    // Add empty cells for days before the first day of the month
    for (let i = 0; i < firstDayOfMonth; i += 1) {
      cells.push(null);
    }

    // Add day numbers
    for (let day = 1; day <= daysInMonth; day += 1) {
      cells.push(day);
    }

    return cells;
  };

  const calendarCells = getCalendarCells();

  // Calendar navigation handlers
  const handlePrevMonth = () => {
    setCalendarDate((prev) => new Date(prev.getFullYear(), prev.getMonth() - 1, 1));
  };

  const handleNextMonth = () => {
    setCalendarDate((prev) => new Date(prev.getFullYear(), prev.getMonth() + 1, 1));
  };

  useEffect(() => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = 'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.7.2/css/all.min.css';
    link.integrity = 'sha512-Evv84Mr4kqVGRNSgIGL/F/aIDqQb7xQ2vcrdIwxfjThSH8CSR7PBEakCr51Ck+w+/U6swU2Im1vVX0SVk9ABhg==';
    link.crossOrigin = 'anonymous';
    link.referrerPolicy = 'no-referrer';
    document.head.appendChild(link);
  }, []);

  const fetchEnrolledCourses = useCallback(() => {
    const token = sessionStorage.getItem('auth_token');
    if (!token) {
      setLoading(false);
      return;
    }

    setLoading(true);
    axios
      .get('http://localhost:3000/current_user', {
        headers: { Authorization: `Bearer ${token}` },
      })
      .then((res) => {
        setUserData(res.data);
        return axios.get(
          `http://localhost:3000/users/${res.data.id}/enrolled_courses`,
          {
            headers: { Authorization: `Bearer ${token}` },
          },
        );
      })
      .then((res) => {
        const validEnrolledCourses = (res.data || []).filter(
          (enrollment) => enrollment && enrollment.id && enrollment.course_name,
        );
        setEnrolledCourses(validEnrolledCourses);
        setLoading(false);
      })
      .catch(() => {
        setEnrolledCourses([]);
        setLoading(false);
      });
  }, []);

  useEffect(() => {
    fetchEnrolledCourses();
  }, [fetchEnrolledCourses, location.pathname]);

  useEffect(() => {
    const handleEnrollmentSuccess = () => {
      fetchEnrolledCourses();
    };

    window.addEventListener('enrollment-success', handleEnrollmentSuccess);

    return () => {
      window.removeEventListener('enrollment-success', handleEnrollmentSuccess);
    };
  }, [fetchEnrolledCourses]);

  const formatDate = (dateString) => {
    if (!dateString) return '';
    const date = new Date(dateString);
    const months = [
      'January',
      'February',
      'March',
      'April',
      'May',
      'June',
      'July',
      'August',
      'September',
      'October',
      'November',
      'December',
    ];
    return `${months[date.getMonth()]}, ${date.getFullYear()}`;
  };

  const calculateDaysLeft = (endDate) => {
    if (!endDate) return '';
    const todayCalc = new Date();
    todayCalc.setHours(0, 0, 0, 0);
    const end = new Date(endDate);
    end.setHours(0, 0, 0, 0);
    const diffTime = end - todayCalc;
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

    if (diffDays < 0) return 'Completed';
    if (diffDays === 0) return 'Ends today';
    if (diffDays === 1) return '1 Day left to finish';
    return `${diffDays} Days left to finish`;
  };

  const calculateDaysUntilStart = (startDate) => {
    if (!startDate) return '';
    const todayCalc = new Date();
    todayCalc.setHours(0, 0, 0, 0);
    const start = new Date(startDate);
    start.setHours(0, 0, 0, 0);
    const diffTime = start - todayCalc;
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

    if (diffDays < 0) return '';
    if (diffDays === 0) return 'Starts today';
    if (diffDays === 1) return 'Starts tomorrow';
    return `${diffDays} Days left to start`;
  };

  // --- Visual helpers for the redesigned course cards (no data logic changed) ---

  const shortDaysLeft = (endDate) => {
    if (!endDate) return '';
    const todayCalc = new Date();
    todayCalc.setHours(0, 0, 0, 0);
    const end = new Date(endDate);
    end.setHours(0, 0, 0, 0);
    const diffDays = Math.ceil((end - todayCalc) / (1000 * 60 * 60 * 24));

    if (diffDays < 0) return '';
    if (diffDays === 0) return 'Ends today';
    if (diffDays === 1) return '1 day left';
    return `${diffDays} days left`;
  };

  const shortDaysUntilStart = (startDate) => {
    if (!startDate) return '';
    const todayCalc = new Date();
    todayCalc.setHours(0, 0, 0, 0);
    const start = new Date(startDate);
    start.setHours(0, 0, 0, 0);
    const diffDays = Math.ceil((start - todayCalc) / (1000 * 60 * 60 * 24));

    if (diffDays < 0) return '';
    if (diffDays === 0) return 'Starts today';
    if (diffDays === 1) return 'Starts tomorrow';
    return `Starts in ${diffDays} days`;
  };

  const calculateProgressPercent = (courseData) => {
    if (!courseData.start_date || !courseData.end_date) return null;
    const start = new Date(courseData.start_date);
    const end = new Date(courseData.end_date);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
      return null;
    }
    start.setHours(0, 0, 0, 0);
    end.setHours(0, 0, 0, 0);
    const todayCalc = new Date();
    todayCalc.setHours(0, 0, 0, 0);

    if (todayCalc < start) return 0;
    if (todayCalc >= end) return 100;

    const total = end - start;
    if (total <= 0) return 100;
    const elapsed = todayCalc - start;
    const percent = Math.round((elapsed / total) * 100);
    return Math.min(99, Math.max(1, percent));
  };

  const buildCourseMeta = (courseData) => {
    const lessons = courseData.lessons_count
      ?? courseData.lessons
      ?? courseData.number_of_lessons;
    const mentor = courseData.mentor_name
      ?? courseData.mentor
      ?? courseData.instructor_name
      ?? courseData.instructor
      ?? courseData.teacher_name;

    const parts = [];
    if (lessons) parts.push(`${lessons} lessons`);
    if (mentor) parts.push(`Mentor: ${mentor}`);
    if (parts.length > 0) return parts.join(' · ');

    // Fallback when the API has no lessons/mentor fields: show the course window
    const shortMonths = [
      'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
      'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
    ];
    const shortFmt = (dateString) => {
      if (!dateString) return '';
      const d = new Date(dateString);
      if (Number.isNaN(d.getTime())) return '';
      return `${shortMonths[d.getMonth()]} ${d.getFullYear()}`;
    };
    const startText = shortFmt(courseData.start_date);
    const endText = shortFmt(courseData.end_date);
    if (startText && endText) return `${startText} – ${endText}`;
    if (startText) return `Starts ${startText}`;
    return 'Enrolled course';
  };

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const ongoingCourses = enrolledCourses
    .filter((course) => {
      if (!course.start_date || !course.end_date) return false;
      const startDate = new Date(course.start_date);
      const endDate = new Date(course.end_date);
      startDate.setHours(0, 0, 0, 0);
      endDate.setHours(0, 0, 0, 0);
      return today >= startDate && today <= endDate;
    })
    .map((course) => ({
      id: course.id,
      month: formatDate(course.start_date),
      name: course.course_name,
      daysLeft: calculateDaysLeft(course.end_date),
      course,
    }));

  const pastCourses = enrolledCourses
    .filter((course) => {
      if (!course.end_date) return false;
      const endDate = new Date(course.end_date);
      endDate.setHours(0, 0, 0, 0);
      return today > endDate;
    })
    .map((course) => ({
      id: course.id,
      month: formatDate(course.start_date),
      name: course.course_name,
      daysLeft: '',
      course,
    }));

  const upcomingCourses = enrolledCourses
    .filter((course) => {
      if (!course.start_date) return false;
      const startDate = new Date(course.start_date);
      startDate.setHours(0, 0, 0, 0);
      return today < startDate;
    })
    .map((course) => ({
      id: course.id,
      month: formatDate(course.start_date),
      name: course.course_name,
      daysLeft: calculateDaysUntilStart(course.start_date),
      course,
    }));

  const otherCourses = enrolledCourses
    .filter((course) => {
      const isOngoing = ongoingCourses.some((oc) => oc.id === course.id);
      const isPast = pastCourses.some((pc) => pc.id === course.id);
      const isUpcoming = upcomingCourses.some((uc) => uc.id === course.id);
      return !isOngoing && !isPast && !isUpcoming;
    })
    .map((course) => {
      let daysLeftText = 'Enrolled';
      if (course.start_date) {
        const startDate = new Date(course.start_date);
        startDate.setHours(0, 0, 0, 0);
        if (today < startDate) {
          daysLeftText = calculateDaysUntilStart(course.start_date);
        }
      }
      return {
        id: course.id,
        month: formatDate(course.start_date) || 'No date',
        name: course.course_name,
        daysLeft: daysLeftText,
        course,
      };
    });

  let visibleCourses = [];
  if (selectedCategory === 'ongoing') {
    visibleCourses = ongoingCourses.slice(
      courseIndex,
      courseIndex + coursesPerPage,
    );
  } else if (selectedCategory === 'past') {
    visibleCourses = pastCourses.slice(
      courseIndex,
      courseIndex + coursesPerPage,
    );
  } else if (selectedCategory === 'upcoming') {
    visibleCourses = upcomingCourses.slice(
      courseIndex,
      courseIndex + coursesPerPage,
    );
  } else if (selectedCategory === 'all') {
    const allCourses = [
      ...ongoingCourses,
      ...upcomingCourses,
      ...pastCourses,
      ...otherCourses,
    ];
    visibleCourses = allCourses.slice(
      courseIndex,
      courseIndex + coursesPerPage,
    );
  }

  const handleNextCourses = () => {
    let courses = [];
    if (selectedCategory === 'ongoing') {
      courses = ongoingCourses;
    } else if (selectedCategory === 'past') {
      courses = pastCourses;
    } else if (selectedCategory === 'upcoming') {
      courses = upcomingCourses;
    } else if (selectedCategory === 'all') {
      courses = [
        ...ongoingCourses,
        ...upcomingCourses,
        ...pastCourses,
        ...otherCourses,
      ];
    }
    if (courseIndex + coursesPerPage < courses.length) {
      setCourseIndex(courseIndex + coursesPerPage);
    }
  };

  const handlePrevCourses = () => {
    if (courseIndex - coursesPerPage >= 0) {
      setCourseIndex(courseIndex - coursesPerPage);
    }
  };

  const details = userData
    ? [
      { label: 'Name :', value: userData.first_name || 'N/A' },
      { label: 'Surname :', value: userData.last_name || 'N/A' },
      { label: 'Email address :', value: userData.email || 'N/A' },
      { label: 'Country :', value: userData.country || 'N/A' },
      { label: 'Contact number :', value: userData.mobile_number || 'N/A' },
      { label: 'Availability :', value: 'Schedule the time slot' },
    ]
    : [];

  const filterOptions = [
    { value: 'all', label: 'All' },
    { value: 'ongoing', label: 'Ongoing' },
    { value: 'upcoming', label: 'Upcoming' },
    { value: 'past', label: 'Past' },
  ];

  // Handle review submission
  const handleReviewSubmit = async (reviewData) => {
    const token = sessionStorage.getItem('auth_token');
    if (!token) {
      throw new Error('You must be logged in to submit a review');
    }

    const response = await axios.post(
      'http://localhost:3000/reviews',
      {
        review: {
          course_id: reviewCourse.course_id || reviewCourse.id,
          title: reviewCourse.course_name || reviewCourse.name,
          body: reviewData.body,
          rating: reviewData.rating,
          flags: {
            structured: reviewData.flags.structured,
            engaging: reviewData.flags.engaging,
            knowledgeable: reviewData.flags.knowledgeable,
          },
        },
      },
      {
        headers: { Authorization: `Bearer ${token}` },
      },
    );

    if (response.status !== 201 && response.status !== 200) {
      throw new Error('Failed to submit review');
    }
  };

  // Handle modal close
  const handleReviewModalClose = () => {
    setShowReviewModal(false);
    setReviewCourse(null);
  };

  const isNextDisabled = (() => {
    if (selectedCategory === 'ongoing') {
      return courseIndex + coursesPerPage >= ongoingCourses.length;
    }
    if (selectedCategory === 'past') {
      return courseIndex + coursesPerPage >= pastCourses.length;
    }
    if (selectedCategory === 'upcoming') {
      return courseIndex + coursesPerPage >= upcomingCourses.length;
    }
    if (selectedCategory === 'all') {
      const allCourses = [
        ...ongoingCourses,
        ...upcomingCourses,
        ...pastCourses,
        ...otherCourses,
      ];
      return courseIndex + coursesPerPage >= allCourses.length;
    }
    return true;
  })();

  return (
    <div className="dashboard-container">
      <div className="navbar-dashboard">
        <h2 className="dashboard-title">Dashboard</h2>
        <div className="orange-navbar">
          <Link to="/">
            Home
            {' '}
            <i className="fas fa-home" />
          </Link>
          <a href="#courses">Courses</a>
          <a href="#settings">Settings</a>
        </div>
      </div>

      <div className="main-content">
        <div className="profile-section ps-card">
          <div className="ps-top">
            <div className="ps-avatar-wrap">
              <img
                src={userData?.avatar_url || '/logo192.png'}
                alt="Profile"
                className="ps-avatar"
              />
              <span className="ps-status-dot" title="Active" />
            </div>
            <div className="ps-identity">
              <h2 className="ps-name">
                {userData
                  ? `${userData.first_name} ${userData.last_name}`
                  : 'Loading...'}
              </h2>
              <p className="ps-role">Student</p>
            </div>
          </div>

          <div className="ps-bottom">
            <div className="ps-actions">
              <button
                type="button"
                className="ps-action-btn"
                aria-label="Messages"
              >
                <i className="fas fa-envelope" />
              </button>
              <button
                type="button"
                className="ps-action-btn"
                aria-label="Video call"
              >
                <i className="fas fa-video" />
              </button>
            </div>
            <div className="ps-timeslots">
              <span className="ps-label">Time Slots</span>
              <button type="button" className="ps-month-btn">
                <i className="far fa-calendar" />
                {' '}
                May 2025
              </button>
            </div>
          </div>
        </div>

        <div className="ongoing-courses ec-section">
          <div className="ec-header">
            <div className="ec-heading">
              <h2 className="ec-title">Enrolled Courses</h2>
            </div>

            <div className="ec-filters">
              {filterOptions.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  className={`ec-pill${
                    option.value === 'past' ? ' ec-pill-past' : ''
                  }${
                    selectedCategory === option.value ? ' ec-pill-active' : ''
                  }`}
                  onClick={() => {
                    setSelectedCategory(option.value);
                    setCourseIndex(0);
                  }}
                >
                  {option.label}
                </button>
              ))}
            </div>

            <div className="ec-nav">
              <button
                type="button"
                className="ec-nav-btn"
                onClick={handlePrevCourses}
                disabled={courseIndex === 0}
                aria-label="Previous courses"
              >
                <i className="fas fa-chevron-left" />
              </button>
              <button
                type="button"
                className="ec-nav-btn"
                onClick={handleNextCourses}
                disabled={isNextDisabled}
                aria-label="Next courses"
              >
                <i className="fas fa-chevron-right" />
              </button>
            </div>
          </div>

          <div className="ec-cards">
            {(() => {
              if (loading) {
                return <div className="ec-empty">Loading courses...</div>;
              }
              if (visibleCourses.length === 0) {
                const categoryTextMap = {
                  ongoing: 'ongoing',
                  past: 'past',
                  upcoming: 'upcoming',
                  all: 'enrolled',
                };
                const categoryText = categoryTextMap[selectedCategory] || 'courses';
                return (
                  <div className="ec-empty">
                    No
                    {' '}
                    {categoryText}
                    {' '}
                    courses found.
                  </div>
                );
              }
              return visibleCourses.map((course) => {
                const courseData = course.course || course;
                const todayDate = new Date();
                todayDate.setHours(0, 0, 0, 0);

                const isCoursePast = courseData.end_date
                  ? (() => {
                    const endDate = new Date(courseData.end_date);
                    endDate.setHours(0, 0, 0, 0);
                    return today > endDate;
                  })()
                  : false;

                let hasNotStarted = false;
                const startDateStr = courseData.start_date;
                if (startDateStr) {
                  const startDate = new Date(startDateStr);
                  if (!Number.isNaN(startDate.getTime())) {
                    startDate.setHours(0, 0, 0, 0);
                    hasNotStarted = todayDate < startDate;
                  }
                }

                const progressPercent = calculateProgressPercent(courseData);
                const progressWidth = (() => {
                  if (isCoursePast) return 100;
                  if (progressPercent !== null) return progressPercent;
                  return 0;
                })();

                let statusText = '';
                if (!isCoursePast) {
                  if (hasNotStarted && startDateStr) {
                    statusText = shortDaysUntilStart(startDateStr);
                  } else if (progressPercent !== null) {
                    const left = shortDaysLeft(courseData.end_date);
                    statusText = left
                      ? `${progressPercent}% · ${left}`
                      : `${progressPercent}%`;
                  } else {
                    statusText = course.daysLeft || 'Enrolled';
                  }
                }

                return (
                  <div
                    className="ec-card"
                    key={course.id || `${course.name}-${course.month}`}
                  >
                    <span className="ec-month">
                      {course.month.replace(',', '')}
                    </span>
                    <h3 className="ec-course-name">{course.name}</h3>
                    <p className="ec-course-meta">
                      {buildCourseMeta(courseData)}
                    </p>
                    <div className="ec-progress-track">
                      <div
                        className="ec-progress-fill"
                        style={{ width: `${progressWidth}%` }}
                      />
                    </div>
                    <div className="ec-card-footer">
                      {isCoursePast ? (
                        <>
                          <span className="ec-status ec-status-completed">
                            <i className="fas fa-check" />
                            {' '}
                            Completed
                          </span>
                          <button
                            type="button"
                            className="ec-btn ec-btn-primary"
                            onClick={() => {
                              setReviewCourse(courseData);
                              setShowReviewModal(true);
                            }}
                          >
                            Review
                          </button>
                        </>
                      ) : (
                        <>
                          <span className="ec-status ec-status-progress">
                            {statusText}
                          </span>
                          <button
                            type="button"
                            className="ec-btn ec-btn-ghost"
                            onClick={() => {
                              setSelectedCourse(courseData);
                              setShowPopup(true);
                            }}
                          >
                            Details
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              });
            })()}
          </div>
        </div>

        <div className="detailed-info">
          <h3>Detailed Information</h3>
          {details.map((item) => (
            <div className="info-item" key={item.label}>
              <span>{item.label}</span>
              <span>{item.value}</span>
            </div>
          ))}
        </div>

        <div className="calendar">
          <div className="calendar-month">
            <button
              type="button"
              className="month-btn"
              onClick={handlePrevMonth}
            >
              Prev
            </button>
            <h3>
              {calendarMonthName}
              {' '}
              {calendarYear}
            </h3>
            <button
              type="button"
              className="month-btn"
              onClick={handleNextMonth}
            >
              Next
            </button>
          </div>
          <div className="calendar-grid">
            {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day) => (
              <div key={day} className="calendar-day calendar-heading">
                {day}
              </div>
            ))}
            {calendarCells.map((day, index) => {
              const isToday = day !== null
                && today.getDate() === day
                && today.getMonth() === calendarMonth
                && today.getFullYear() === calendarYear;

              const dayEvents = [];
              if (day !== null) {
                const cellDate = new Date(calendarYear, calendarMonth, day);
                cellDate.setHours(0, 0, 0, 0);

                enrolledCourses.forEach((course) => {
                  if (!course.start_date) return;

                  const startDate = new Date(course.start_date);
                  if (Number.isNaN(startDate.getTime())) return;
                  startDate.setHours(0, 0, 0, 0);

                  const endDateRaw = course.end_date
                    ? new Date(course.end_date)
                    : null;
                  const endDate = endDateRaw && !Number.isNaN(endDateRaw.getTime())
                    ? (() => {
                      const d = new Date(endDateRaw);
                      d.setHours(0, 0, 0, 0);
                      return d;
                    })()
                    : null;

                  if (endDate && endDate < today) return;

                  const isDateWithinCourse = startDate <= cellDate
                    && (!endDate || cellDate <= endDate);

                  if (!isDateWithinCourse) return;

                  const hasStarted = startDate <= today && (!endDate || endDate >= today);
                  const isUpcomingCourse = startDate > today;

                  if (hasStarted) {
                    dayEvents.push({
                      type: 'started',
                      courseName: course.course_name,
                      courseId: course.id,
                    });
                  } else if (isUpcomingCourse) {
                    dayEvents.push({
                      type: 'upcoming',
                      courseName: course.course_name,
                      courseId: course.id,
                    });
                  }
                });
              }

              const eventTypes = dayEvents.map((event) => event.type);
              const hasStartedEvent = eventTypes.includes('started');
              const hasUpcomingEvent = eventTypes.includes('upcoming');

              const cellKey = day === null
                ? `empty-${calendarYear}-${calendarMonth}-${index}`
                : `day-${calendarYear}-${calendarMonth}-${day}`;

              let eventClass = '';
              if (hasStartedEvent) {
                eventClass = ' event-started';
              } else if (hasUpcomingEvent) {
                eventClass = ' event-upcoming';
              }

              return (
                <div
                  key={cellKey}
                  className={`calendar-day${
                    day === null ? ' empty' : ''
                  }${eventClass}${isToday ? ' current-day' : ''}${
                    dayEvents.length ? ' has-event' : ''
                  }`}
                >
                  <span className="calendar-day-number">{day ?? ''}</span>
                  {dayEvents.length > 0 && (
                    <>
                      <div className="calendar-event-dots">
                        {dayEvents.map((event) => (
                          <span
                            key={`${event.courseId}-${event.type}`}
                            className={`event-dot dot-${event.type}`}
                          />
                        ))}
                      </div>
                      <div className="calendar-event-card">
                        <div className="calendar-card-header">
                          <h4>Courses</h4>
                          <span className="calendar-card-date">
                            {calendarMonthName}
                            {' '}
                            {day}
                          </span>
                        </div>
                        {hasStartedEvent && (
                          <div className="calendar-card-section started-section">
                            <div className="section-header">
                              <span className="section-dot dot-started" />
                              <span className="section-title">Started</span>
                            </div>
                            <ul className="course-list">
                              {dayEvents
                                .filter((event) => event.type === 'started')
                                .map((event) => (
                                  <li key={`${event.courseId}-started`}>
                                    {event.courseName}
                                  </li>
                                ))}
                            </ul>
                          </div>
                        )}
                        {hasUpcomingEvent && (
                          <div className="calendar-card-section upcoming-section">
                            <div className="section-header">
                              <span className="section-dot dot-upcoming" />
                              <span className="section-title">Upcoming</span>
                            </div>
                            <ul className="course-list">
                              {dayEvents
                                .filter((event) => event.type === 'upcoming')
                                .map((event) => (
                                  <li key={`${event.courseId}-upcoming`}>
                                    {event.courseName}
                                  </li>
                                ))}
                            </ul>
                          </div>
                        )}
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </div>
          <div className="calendar-legend">
            <div className="legend-item">
              <span className="legend-dot dot-started" />
              <span>Started</span>
            </div>
            <div className="legend-item">
              <span className="legend-dot dot-upcoming" />
              <span>Upcoming</span>
            </div>
          </div>
        </div>

        {/* Inbox panel — now its own reusable component (see Inbox.jsx) */}
        <Inbox />
      </div>

      {showPopup && selectedCourse && (
        <Details
          course={selectedCourse}
          onClose={() => setShowPopup(false)}
          isEnrolled
        />
      )}

      <ReviewModal
        open={showReviewModal}
        course={
          reviewCourse
            ? {
              id: reviewCourse.course_id || reviewCourse.id,
              name: reviewCourse.course_name || reviewCourse.name,
            }
            : null
        }
        onClose={handleReviewModalClose}
        onSubmit={handleReviewSubmit}
      />
    </div>
  );
};

export default Dashboard;
