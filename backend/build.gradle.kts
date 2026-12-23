plugins {
    java
    checkstyle
    id("org.springframework.boot") version "4.1.0"
    id("io.spring.dependency-management") version "1.1.7"
}

group = "art"
version = "0.0.1-SNAPSHOT"
description = "yesulin"

java {
    toolchain {
        languageVersion = JavaLanguageVersion.of(25)
    }
}

repositories {
    mavenCentral()
}

checkstyle {
    toolVersion = "13.10.0"
    configFile = file("checkstyle/wooteco_checks.xml")
}

dependencies {
    val querydslVersion = "7.6"
    val shedlockVersion = "7.10.1"

    implementation(platform("software.amazon.awssdk:bom:2.49.2"))
    implementation(platform("org.testcontainers:testcontainers-bom:2.0.5"))
    implementation("org.springframework.boot:spring-boot-starter-data-jpa")
    implementation("org.springframework.boot:spring-boot-starter-aspectj")
    implementation("org.springframework.boot:spring-boot-starter-actuator")
    implementation("com.github.ben-manes.caffeine:caffeine")
    implementation("org.springframework.boot:spring-boot-starter-flyway")
    implementation("org.springframework.boot:spring-boot-starter-mail")
    implementation("org.eclipse.angus:angus-mail")
    implementation("org.springframework.boot:spring-boot-starter-validation")
    implementation("org.springframework.boot:spring-boot-starter-webmvc")
    implementation("org.jsoup:jsoup:1.23.2")
    implementation("org.apache.pdfbox:pdfbox:3.0.8")
    implementation("com.twelvemonkeys.imageio:imageio-webp:3.13.1")
    implementation("com.drewnoakes:metadata-extractor:2.19.0")
    implementation("io.github.openfeign.querydsl:querydsl-jpa:$querydslVersion")
    implementation("at.favre.lib:bcrypt:0.10.2")
    implementation("software.amazon.awssdk:s3")
    implementation("software.amazon.awssdk:sqs")
    implementation("software.amazon.awssdk:cloudfront")
    implementation("software.amazon.awssdk:bedrockruntime")
    implementation("software.amazon.awssdk:url-connection-client")
    implementation("software.amazon.awssdk:apache5-client")
    implementation("org.apache.httpcomponents.core5:httpcore5")
    implementation("org.testcontainers:testcontainers-localstack")
    implementation("org.springframework.boot:spring-boot-starter-security-oauth2-client")
    implementation("org.springframework.boot:spring-boot-starter-session-jdbc")
    implementation("org.flywaydb:flyway-mysql")
    implementation("net.javacrumbs.shedlock:shedlock-spring:$shedlockVersion")
    implementation("net.javacrumbs.shedlock:shedlock-provider-jdbc-template:$shedlockVersion")
    compileOnly("org.projectlombok:lombok")
    annotationProcessor("org.projectlombok:lombok")
    annotationProcessor("io.github.openfeign.querydsl:querydsl-apt:$querydslVersion:jpa")
    annotationProcessor("jakarta.persistence:jakarta.persistence-api")
    runtimeOnly("com.mysql:mysql-connector-j")
    runtimeOnly("com.h2database:h2")
    testImplementation("org.springframework.boot:spring-boot-starter-data-jpa-test")
    testImplementation("org.springframework.boot:spring-boot-starter-flyway-test")
    testImplementation("org.springframework.boot:spring-boot-starter-webmvc-test")
    testImplementation("org.springframework.security:spring-security-test")
    testCompileOnly("org.projectlombok:lombok")
    testAnnotationProcessor("org.projectlombok:lombok")
    testRuntimeOnly("org.junit.platform:junit-platform-launcher")
}

tasks.withType<Test> {
    inputs.file("scripts/rearm_document_conversion.sql")
    useJUnitPlatform()
    maxHeapSize = "2g"
    systemProperty("spring.profiles.active", "test")
    systemProperty("spring.flyway.locations", "classpath:db/migration")
    systemProperty("spring.test.context.cache.maxSize", "16")
}

tasks.bootJar {
    archiveFileName = "application.jar"
}


tasks.register<JavaExec>("adminDeletionPasswordHash") {
    group = "application"
    description = "Prompts for the admin deletion password and prints only its BCrypt hash."
    classpath = sourceSets["main"].runtimeClasspath
    mainClass = "art.yesulin.auth.infrastructure.admin.AdminDeletionPasswordHashGenerator"
    standardInput = System.`in`
    if (project.hasProperty("adminDeletionPasswordFromStdin")) {
        args("--stdin")
    }
}
