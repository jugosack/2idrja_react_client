/* eslint-disable */
import React, { useRef, useState, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import axios from "axios";
import "./Home.css";
import "bootstrap/dist/css/bootstrap.min.css";
import Navbar from "./ui/Navbar";
import Hero from "./ui/Hero";
import OurMisiion from "./ui/OurMission";
import Footer from "./ui/Footer";
import CourseCard from "./ui/CourseCard";
import VisitorCounter from "./ui/VisitorCounter";
import TestimoniesCarousel from "./ui/TestimoniesCarousel";
import WhatWeDo from "./ui/WhatWeDo";
import OurCoreBeliefs from "./ui/OurCoreBeliefs";
import WebsiteCarousel from "./ui/WebsitesCarousel";
import Details from "./ui/HTMLdetails";
import { ReactComponent as ArrowSVGL } from "./icons/small-arrow-prev-small-svgrepo-com.svg";

function Home() {
  const carouselRef = useRef(null);
  const navigate = useNavigate();
  const [courses, setCourses] = useState([]);
  const [isAdmin, setIsAdmin] = useState(false);
  const [selectedCourse, setSelectedCourse] = useState(null);
  const [enrolledCourseIds, setEnrolledCourseIds] = useState([]);

  const scrollNext = () => {
    carouselRef.current?.scrollBy({ left: 280, behavior: "smooth" });
  };

  const scrollPrev = () => {
    carouselRef.current?.scrollBy({ left: -280, behavior: "smooth" });
  };

  const openDetails = (course) => {
    setSelectedCourse(course);
  };

  const closeDetails = () => {
    setSelectedCourse(null);
  };

  // Helper function to check if course hasn't started yet
  const isCourseUpcoming = (startDate) => {
    if (!startDate) return false;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const courseStart = new Date(startDate);
    courseStart.setHours(0, 0, 0, 0);
    return courseStart >= today; // Course starts today or in the future
  };

  // Fetch enrolled courses
  const fetchEnrolledCourses = useCallback(async () => {
    const token = sessionStorage.getItem("auth_token") || sessionStorage.getItem("token");
    if (!token || isAdmin) {
      setEnrolledCourseIds([]);
      return;
    }

    try {
      const userRes = await axios.get("http://localhost:3000/current_user", {
        headers: { Authorization: `Bearer ${token}` },
      });

      const enrolledRes = await axios.get(
        `http://localhost:3000/users/${userRes.data.id}/enrolled_courses`,
        {
          headers: { Authorization: `Bearer ${token}` },
        }
      );

      const enrolledIds = (enrolledRes.data || [])
        .filter((enrollment) => enrollment && enrollment.id)
        .map((enrollment) => enrollment.id);

      setEnrolledCourseIds(enrolledIds);
    } catch (error) {
      console.error("Error fetching enrolled courses:", error);
      setEnrolledCourseIds([]);
    }
  }, [isAdmin]);

  useEffect(() => {
    const fetchData = async () => {
      const token = sessionStorage.getItem("token");
      let isAdminFlag = false;

      if (token) {
        try {
          const res = await axios.get("http://localhost:3000/current_user", {
            headers: { Authorization: `Bearer ${token}` },
          });
          console.log("User role:", res.data.role);
          isAdminFlag = res.data.role === "admin";
          setIsAdmin(isAdminFlag);
        } catch (error) {
          console.error("Error fetching current_user:", error);
          setIsAdmin(false);
        }
      }

      try {
        const courseRes = await axios.get("http://localhost:3000/courses");
        setCourses(courseRes.data);
      } catch (err) {
        console.error("Error fetching courses:", err);
      }
    };

    fetchData();
    fetchEnrolledCourses();
  }, [fetchEnrolledCourses]);

  // Listen for enrollment success events to refresh enrollment status
  useEffect(() => {
    const handleEnrollmentSuccess = () => {
      fetchEnrolledCourses();
    };

    window.addEventListener("enrollment-success", handleEnrollmentSuccess);

    return () => {
      window.removeEventListener("enrollment-success", handleEnrollmentSuccess);
    };
  }, [fetchEnrolledCourses]);

  console.log("Final isAdmin in Home:", isAdmin);

  // Filter courses to show only upcoming ones (for regular users)
  // Admin can see all courses
  const displayedCourses = isAdmin
    ? courses
    : courses.filter((course) => isCourseUpcoming(course.start_date));

  return (
    <>
      <div className="background w-100">
        <Navbar />
        <Hero />
      </div>

      <div className="d-flex flex-column">
        <OurCoreBeliefs />
      </div>

      {/* Courses Section with Header */}
      <div className="courses-section">
        <h2 className="courses-section-title">Enroll for Incoming Courses</h2>
        
        <div className="carousel-container">
          <button
            className="carousel-control-prev"
            type="button"
            onClick={scrollPrev}
          >
            <ArrowSVGL className="svgCarouselArrowCourse" />
          </button>

          <div className="carousel-wrapper" ref={carouselRef}>
            {displayedCourses.map((course) => (
              <CourseCard
                key={course.id}
                image={course.image_url || "/default-course.jpg"}
                title={course.course_name}
                description={course.description}
                duration={`${course.start_date} - ${course.end_date}`}
                price={`€${course.fee}`}
                discount=""
                places={`${course.places_left} places left`}
                onDetailsClick={() => openDetails(course)}
                isAdmin={isAdmin}
                courseId={course.id}
              />
            ))}
          </div>

          <button
            className="carousel-control-next"
            type="button"
            onClick={scrollNext}
          >
            <ArrowSVGL className="svgCarouselArrowCourse" />
          </button>
        </div>
      </div>

      <VisitorCounter />
      <WebsiteCarousel />
      <OurMisiion />
      <WhatWeDo />
      <TestimoniesCarousel />
      <Footer />

      {/* Course Details Modal */}
      {selectedCourse && (
        <Details
          course={selectedCourse}
          onClose={closeDetails}
          isEnrolled={enrolledCourseIds.includes(selectedCourse.id)}
        />
      )}
    </>
  );
}

export default Home;